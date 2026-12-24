import { DEFAULT_CEO_EMAIL } from "#/lib/notify";
import type { EmployeeRow } from "#/lib/types";

export type HierarchyPerson = {
	associateOID: string;
	displayName: string;
	email: string | null;
	reportsToName: string | null;
	managerName: string | null;
	supervisorName: string | null;
	isCeo: boolean;
	isBlLeader: boolean;
	children: HierarchyPerson[];
};

export type HierarchyView = {
	ceoEmail: string;
	ceo: HierarchyPerson | null;
	unattached: HierarchyPerson[];
	counts: {
		people: number;
		blLeaders: number;
		inTree: number;
	};
};

export type BlLeaderOption = {
	associateOID: string;
	displayName: string;
	email: string | null;
};

export function employeeIndex(employees: EmployeeRow[]) {
	const byOid = new Map<string, EmployeeRow>();
	for (const employee of employees) {
		if (employee.associateOID) byOid.set(employee.associateOID, employee);
	}
	return byOid;
}

export function findCeo(
	employees: EmployeeRow[],
	ceoEmail = DEFAULT_CEO_EMAIL,
) {
	const target = ceoEmail.trim().toLowerCase();
	return (
		employees.find(
			(employee) => employee.email?.trim().toLowerCase() === target,
		) ?? null
	);
}

export function listBlLeaders(employees: EmployeeRow[]) {
	const byOid = employeeIndex(employees);
	const ceo = findCeo(employees);
	return employees
		.filter((employee) => placeInHierarchy(employee, byOid, ceo).isBlLeader)
		.sort(compareName)
		.map(
			(employee): BlLeaderOption => ({
				associateOID: employee.associateOID,
				displayName: employee.displayName,
				email: employee.email,
			}),
		);
}

export function listManagers(employees: EmployeeRow[]) {
	const byOid = employeeIndex(employees);
	const ceo = findCeo(employees);
	const managerIds = new Set<string>();
	for (const employee of employees) {
		if (
			!employee.managerOID ||
			employee.managerOID === employee.associateOID ||
			!byOid.has(employee.managerOID)
		) {
			continue;
		}
		managerIds.add(employee.managerOID);
	}
	if (ceo) managerIds.delete(ceo.associateOID);
	return [...managerIds]
		.map((oid) => byOid.get(oid))
		.filter((employee): employee is EmployeeRow => Boolean(employee))
		.sort(compareName)
		.map(
			(employee): BlLeaderOption => ({
				associateOID: employee.associateOID,
				displayName: employee.displayName,
				email: employee.email,
			}),
		);
}

export function listManagerDigestRecipients(employees: EmployeeRow[]) {
	const leaders = new Set(
		listBlLeaders(employees).map((leader) => leader.associateOID),
	);
	return listManagers(employees).filter(
		(manager) => !leaders.has(manager.associateOID),
	);
}

export function directReportsOf(managerOid: string, employees: EmployeeRow[]) {
	return employees
		.filter(
			(employee) =>
				employee.managerOID === managerOid &&
				employee.associateOID !== managerOid,
		)
		.sort(compareName);
}

export function descendantsOf(
	leaderOid: string,
	employees: EmployeeRow[],
): EmployeeRow[] {
	const byOid = employeeIndex(employees);
	if (!byOid.has(leaderOid)) return [];
	const childrenByManager = new Map<string, EmployeeRow[]>();
	for (const employee of employees) {
		if (!employee.managerOID || employee.managerOID === employee.associateOID) {
			continue;
		}
		if (!byOid.has(employee.managerOID)) continue;
		const list = childrenByManager.get(employee.managerOID) ?? [];
		list.push(employee);
		childrenByManager.set(employee.managerOID, list);
	}
	const found: EmployeeRow[] = [];
	const seen = new Set<string>([leaderOid]);
	const queue = [...(childrenByManager.get(leaderOid) ?? [])];
	while (queue.length) {
		const current = queue.shift();
		if (!current || seen.has(current.associateOID)) continue;
		seen.add(current.associateOID);
		found.push(current);
		queue.push(...(childrenByManager.get(current.associateOID) ?? []));
	}
	return found.sort(compareName);
}

function personByOid(byOid: Map<string, EmployeeRow>, oid: string | null) {
	if (!oid) return null;
	return byOid.get(oid) ?? null;
}

function isCeoPerson(person: EmployeeRow | null, ceo: EmployeeRow | null) {
	return ceo != null && person?.associateOID === ceo.associateOID;
}

export function placeInHierarchy(
	employee: EmployeeRow,
	byOid: Map<string, EmployeeRow>,
	ceo: EmployeeRow | null,
) {
	const reportsTo = personByOid(byOid, employee.managerOID);
	const oneUp = reportsTo;
	const twoUp = personByOid(byOid, oneUp?.managerOID ?? null);
	const isCeo = isCeoPerson(employee, ceo);
	return {
		reportsTo,
		manager: isCeo || isCeoPerson(oneUp, ceo) ? null : oneUp,
		supervisor: isCeo || isCeoPerson(twoUp, ceo) ? null : twoUp,
		isCeo,
		isBlLeader: !isCeo && isCeoPerson(oneUp, ceo),
	};
}

function businessLineLeader(
	person: EmployeeRow,
	byOid: Map<string, EmployeeRow>,
	ceo: EmployeeRow | null,
) {
	let current: EmployeeRow | null = person;
	const seen = new Set<string>();
	while (current && !seen.has(current.associateOID)) {
		seen.add(current.associateOID);
		const place = placeInHierarchy(current, byOid, ceo);
		if (place.isBlLeader) return current;
		if (place.isCeo) return null;
		current = place.reportsTo;
	}
	return null;
}

export function roleEmails(
	person: EmployeeRow,
	employees: EmployeeRow[],
	ceoEmail = DEFAULT_CEO_EMAIL,
) {
	const byOid = employeeIndex(employees);
	const ceo = findCeo(employees, ceoEmail);
	const place = placeInHierarchy(person, byOid, ceo);
	return {
		managerEmail: place.manager?.email ?? null,
		supervisorEmail: place.supervisor?.email ?? null,
		businessLineLeaderEmail:
			businessLineLeader(person, byOid, ceo)?.email ?? null,
	};
}

function compareName(a: EmployeeRow, b: EmployeeRow) {
	return a.displayName.localeCompare(b.displayName, undefined, {
		sensitivity: "base",
	});
}

function toPerson(
	employee: EmployeeRow,
	byOid: Map<string, EmployeeRow>,
	ceo: EmployeeRow | null,
	childrenByManager: Map<string, EmployeeRow[]>,
	trail: Set<string>,
): HierarchyPerson {
	const place = placeInHierarchy(employee, byOid, ceo);
	const person: HierarchyPerson = {
		associateOID: employee.associateOID,
		displayName: employee.displayName,
		email: employee.email,
		reportsToName: place.reportsTo?.displayName ?? null,
		managerName: place.manager?.displayName ?? null,
		supervisorName: place.supervisor?.displayName ?? null,
		isCeo: place.isCeo,
		isBlLeader: place.isBlLeader,
		children: [],
	};
	if (trail.has(employee.associateOID)) return person;
	const next = new Set(trail);
	next.add(employee.associateOID);
	const kids = childrenByManager.get(employee.associateOID) ?? [];
	person.children = kids.map((child) =>
		toPerson(child, byOid, ceo, childrenByManager, next),
	);
	return person;
}

function countPeople(nodes: HierarchyPerson[]): number {
	return nodes.reduce(
		(total, node) => total + 1 + countPeople(node.children),
		0,
	);
}

export function buildEmployeeHierarchy(
	employees: EmployeeRow[],
	ceoEmail = DEFAULT_CEO_EMAIL,
): HierarchyView {
	const byOid = employeeIndex(employees);
	const ceo = findCeo(employees, ceoEmail);
	const childrenByManager = new Map<string, EmployeeRow[]>();
	for (const employee of employees) {
		if (!employee.managerOID || employee.managerOID === employee.associateOID) {
			continue;
		}
		if (!byOid.has(employee.managerOID)) continue;
		const list = childrenByManager.get(employee.managerOID) ?? [];
		list.push(employee);
		childrenByManager.set(employee.managerOID, list);
	}
	for (const list of childrenByManager.values()) list.sort(compareName);

	const ceoNode = ceo
		? toPerson(ceo, byOid, ceo, childrenByManager, new Set())
		: null;
	const inTree = new Set<string>();
	const mark = (node: HierarchyPerson) => {
		inTree.add(node.associateOID);
		for (const child of node.children) mark(child);
	};
	if (ceoNode) mark(ceoNode);

	const leftover = employees.filter(
		(employee) => !inTree.has(employee.associateOID),
	);
	const leftoverIds = new Set(
		leftover.map((employee) => employee.associateOID),
	);
	const unattachedByManager = new Map<string, EmployeeRow[]>();
	for (const employee of leftover) {
		if (
			!employee.managerOID ||
			employee.managerOID === employee.associateOID ||
			!leftoverIds.has(employee.managerOID)
		) {
			continue;
		}
		const list = unattachedByManager.get(employee.managerOID) ?? [];
		list.push(employee);
		unattachedByManager.set(employee.managerOID, list);
	}
	for (const list of unattachedByManager.values()) list.sort(compareName);
	const roots = leftover
		.filter(
			(employee) =>
				!employee.managerOID ||
				employee.managerOID === employee.associateOID ||
				!leftoverIds.has(employee.managerOID),
		)
		.sort(compareName);

	const blLeaders = employees.filter(
		(employee) => placeInHierarchy(employee, byOid, ceo).isBlLeader,
	).length;

	return {
		ceoEmail,
		ceo: ceoNode,
		unattached: roots.map((employee) =>
			toPerson(employee, byOid, ceo, unattachedByManager, new Set()),
		),
		counts: {
			people: employees.length,
			blLeaders,
			inTree: inTree.size,
		},
	};
}
