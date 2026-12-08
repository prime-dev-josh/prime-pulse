import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { Pause, Play } from "lucide-react";
import {
  type ReactNode,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AppShell } from "#/components/app-shell";
import {
  EmailBodyEditor,
  type EmailBodyEditorHandle,
} from "#/components/email-body-editor";
import { EmailPreviewFrame } from "#/components/email-preview-frame";
import { Button } from "#/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "#/components/ui/dialog";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { Textarea } from "#/components/ui/textarea";
import {
  formatDate,
  formatSendAt,
  formatTimestamp,
  normalizeSendAt,
} from "#/lib/dates";
import {
  EMPLOYEE_SEND_WINDOW_MINUTES,
  addMinutesToClock,
} from "#/lib/employee-send-time";
import {
  BODY_IMAGE_ACCEPT,
  type BodyMedia,
  isAllowedImageUrl,
  mediaSrc,
  pruneBodyMedia,
  readBodyImageFile,
} from "#/lib/email-body";
import {
  DEFAULT_CEO_EMAIL,
  isEmailAddress,
  parseNotifyList,
  ROLE_CC,
  ROLE_CC_TOKENS,
} from "#/lib/notify";
import {
  fillPlaceholders,
  PLACEHOLDERS,
  previewPlaceholders,
} from "#/lib/schedule";
import { actionErrorMessage, toastAction, toastError } from "#/lib/toast";
import type { EmailTemplate, MilestoneType, TemplateKind } from "#/lib/types";
import {
  DEFAULT_ANNIVERSARY_YEARS,
  DEFAULT_SEND_AT,
  isCeoKind,
  isFixedRecipientKind,
  isLocationKind,
  isMonthlyKind,
  MILESTONE_BADGE,
  TEMPLATE_KIND_COPY,
} from "#/lib/types";
import { cn } from "#/lib/utils";
import {
  getBllPreview,
  getCeoYearMarks,
  getCurrentUser,
  getEmployeeOptions,
  getLocationPreview,
  getManagerPreview,
  getTemplates,
  prepareTemplateTest,
  saveEmailTemplate,
  sendTemplateTest,
  setEmailTemplateEnabled,
} from "#/server/functions";

function personOptionLabel(person: {
  displayName: string;
  email: string | null;
}) {
  return person.email
    ? `${person.displayName} · ${person.email}`
    : person.displayName;
}

type TestDraft = {
  to: string;
  kind: TemplateKind;
  ccEmails: string[];
  personOid: string;
  subject: string;
  body: string;
  emailMedia: BodyMedia[];
};

function testPayload(draft: TestDraft) {
  return {
    to: draft.to.trim(),
    kind: draft.kind,
    ccEmails: draft.ccEmails,
    personOid: draft.personOid.trim() || undefined,
    subject: draft.subject,
    body: draft.body,
    emailMedia: draft.emailMedia,
  };
}

function PreviewToSelect({
  label,
  people,
  value,
  onChange,
}: {
  label: string;
  people: Array<{
    associateOID: string;
    displayName: string;
    email: string | null;
  }>;
  value: string;
  onChange: (oid: string) => void;
}) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className="max-w-full min-w-0 flex-1 rounded-md border border-[var(--line)] bg-card px-2 py-1 text-xs text-[var(--brand-ink)]"
    >
      {people.map((person) => (
        <option key={person.associateOID} value={person.associateOID}>
          {personOptionLabel(person)}
        </option>
      ))}
    </select>
  );
}

type FormState = {
  id?: number;
  name: string;
  kind: TemplateKind;
  milestoneTypes: MilestoneType;
  daysBeforeMonthStart: number;
  anniversaryYearsText: string;
  toText: string;
  recipientText: string;
  sendAt: string;
  emailSubject: string;
  emailBody: string;
  emailMedia: BodyMedia[];
};

const KINDS: TemplateKind[] = [
  "employee_day_of",
  "manager_monthly",
  "bll_monthly",
  "location_monthly",
  "ceo_anniversary",
];

function defaultSubject(kind: TemplateKind) {
  if (kind === "employee_day_of") return "Happy {{firstName}}";
  if (isMonthlyKind(kind)) return "Upcoming milestones in {{month}}";
  return "Milestones in {{month}}";
}

function defaultBody(kind: TemplateKind) {
  if (kind === "employee_day_of") {
    return "Hi {{firstName}},\n\nEveryone at Prime AE is wishing you a great day on {{date}}.\n\nThank you for being part of the team.";
  }
  if (kind === "manager_monthly") {
    return "Hi {{managerName}},\n\nThese teammates have birthdays or anniversaries in {{month}}:\n\n{{employeeList}}\n\nPlease plan notes and check-ins.";
  }
  if (kind === "bll_monthly") {
    return "Hi {{leaderName}},\n\nThese teammates have birthdays or anniversaries in {{month}}:\n\n{{employeeList}}\n\nPlease plan notes and check-ins.";
  }
  if (kind === "location_monthly") {
    return "Hi,\n\nThese teammates have birthdays or anniversaries in {{month}}:\n\n{{employeeList}}\n\nPlease plan notes and check-ins.";
  }
  return "These teammates are marking milestones in {{month}}:\n\n{{employeeList}}";
}

function emptyForm(kind: TemplateKind = "employee_day_of"): FormState {
  return {
    name: "",
    kind,
    milestoneTypes: kind === "ceo_anniversary" ? "anniversary" : "birthday",
    daysBeforeMonthStart: 14,
    anniversaryYearsText: DEFAULT_ANNIVERSARY_YEARS.join(", "),
    toText: "",
    recipientText: "",
    sendAt: DEFAULT_SEND_AT,
    emailSubject: defaultSubject(kind),
    emailBody: defaultBody(kind),
    emailMedia: [],
  };
}

function parseYears(text: string) {
  const years = text
    .split(/[\s,;]+/)
    .map((part) => Number(part))
    .filter((value) => Number.isInteger(value) && value >= 1 && value <= 80);
  return [...new Set(years)].sort((a, b) => a - b);
}

function yearsLabel(years: number[]) {
  if (!years.length) return "No milestones";
  return years.map((year) => `${year}${ordinal(year)}`).join(", ");
}

function ordinal(value: number) {
  const ones = value % 10;
  const tens = value % 100;
  if (tens >= 11 && tens <= 13) return "th";
  if (ones === 1) return "st";
  if (ones === 2) return "nd";
  if (ones === 3) return "rd";
  return "th";
}

function employeeTypeLabel(type: MilestoneType) {
  if (type === "birthday") return "birthday";
  return "work anniversary";
}

function templateBlurb(kind: TemplateKind, type: MilestoneType) {
  if (kind === "employee_day_of") {
    if (type === "birthday") return "Sent to the employee on their birthday.";
    return "Sent to the employee on their work anniversary.";
  }
  if (kind === "manager_monthly") {
    if (type === "birthday")
      return "Sent to each manager ahead of the month, listing upcoming birthdays.";
    return "Sent to each manager ahead of the month, listing upcoming work anniversaries.";
  }
  if (kind === "bll_monthly") {
    if (type === "birthday")
      return "Sent to each business line leader ahead of the month, listing upcoming birthdays.";
    return "Sent to each business line leader ahead of the month, listing upcoming work anniversaries.";
  }
  if (kind === "location_monthly") {
    if (type === "birthday")
      return "Sent to the addresses you add ahead of the month, listing upcoming birthdays by state.";
    return "Sent to the addresses you add ahead of the month, listing upcoming work anniversaries by state.";
  }
  return TEMPLATE_KIND_COPY[kind].blurb;
}

function monthLeadCopy(days: number) {
  if (days === 0) return "on the first of the month";
  return `${days} day${days === 1 ? "" : "s"} before the first of the month`;
}

function employeeSendWindowLabel(sendAt: string) {
  const start = formatSendAt(sendAt);
  const end = formatSendAt(addMinutesToClock(sendAt, EMPLOYEE_SEND_WINDOW_MINUTES));
  return `between ${start} and ${end} ET`;
}

function ruleSummary(template: EmailTemplate) {
  const at = `at ${formatSendAt(template.sendAt)} ET`;
  if (template.kind === "employee_day_of") {
    return `To the employee, on the day of their ${employeeTypeLabel(template.milestoneTypes)}, ${employeeSendWindowLabel(template.sendAt)} (a unique minute per person; not on the quarter-hour).`;
  }
  if (isMonthlyKind(template.kind)) {
    const focus =
      template.milestoneTypes === "birthday" ? "birthdays" : "anniversaries";
    if (template.kind === "location_monthly") {
      const addresses = template.toEmails.filter(isEmailAddress);
      const to = addresses.length ? addresses.join(", ") : "addresses you add";
      return `To ${to}, ${monthLeadCopy(template.daysBeforeMonthStart)}, ${at}, listing ${focus} by state in the coming month.`;
    }
    const audience =
      template.kind === "bll_monthly"
        ? "each business line leader"
        : "each manager";
    return `To ${audience}, ${monthLeadCopy(template.daysBeforeMonthStart)}, ${at}, for ${focus} in the coming month.`;
  }
  return `To the CEO, ${monthLeadCopy(template.daysBeforeMonthStart)}, ${at}, on ${yearsLabel(template.anniversaryYears)} milestones in the coming month.`;
}

function nextSendLine(template: EmailTemplate) {
  if (!template.enabled) return "Paused.";
  if (template.kind === "employee_day_of") {
    return `Sends ${employeeSendWindowLabel(template.sendAt)}`;
  }
  return `Sends at ${formatSendAt(template.sendAt)} ET`;
}

function TemplateCard({
  template,
  busy,
  onEdit,
  onSetEnabled,
  className,
}: {
  template: EmailTemplate;
  busy: boolean;
  onEdit: (template: EmailTemplate) => void;
  onSetEnabled: (input: { id: number; enabled: boolean; name: string }) => void;
  className?: string;
}) {
  const copy = useRef<HTMLDivElement>(null);
  const [panel, setPanel] = useState(0);
  useLayoutEffect(() => {
    const source = copy.current;
    if (!source) return;
    const sync = () => setPanel(source.offsetHeight);
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(source);
    return () => observer.disconnect();
  }, []);
  const accent = template.enabled ? "var(--brand-jade)" : "var(--brand-red)";
  return (
    <article
      className={cn(
        "flex items-stretch overflow-hidden rounded-xl border shadow-sm transition-colors",
        className,
      )}
      style={{
        borderColor: accent,
        backgroundColor: `color-mix(in srgb, ${accent} 22%, var(--card))`,
      }}
    >
      <div ref={copy} className="flex min-h-0 min-w-0 flex-1 flex-col p-4">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-xl font-semibold text-[var(--sea-ink)]">
            {template.name}
          </h3>
          {(template.kind === "employee_day_of" ||
            isMonthlyKind(template.kind)) &&
          template.milestoneTypes ? (
            <span
              className={cn(
                "inline-flex rounded-full px-2 py-0.5 text-xs font-medium",
                MILESTONE_BADGE[template.milestoneTypes].className,
              )}
            >
              {MILESTONE_BADGE[template.milestoneTypes].label}
            </span>
          ) : null}
        </div>
        <p className="mt-1 text-sm">{template.emailSubject}</p>
        <p className="mt-2 min-h-[3.75rem] text-sm leading-5 text-[var(--brand-indigo-light)]">
          {ruleSummary(template)}
        </p>
        <p className="mt-1 text-sm font-medium text-[var(--brand-ink)]">
          {nextSendLine(template)}
        </p>
        <div className="mt-auto flex items-center justify-between gap-3 pt-4">
          <p className="text-xs text-[var(--sea-ink-soft)]">
            Updated {formatTimestamp(template.updatedAt)}
          </p>
          <Button size="sm" variant="outline" onClick={() => onEdit(template)}>
            Edit
          </Button>
        </div>
      </div>
      <aside
        aria-busy={busy}
        style={{
          width: panel,
          borderColor: accent,
          backgroundColor: `color-mix(in srgb, ${accent} 18%, transparent)`,
        }}
        className="relative flex shrink-0 flex-col overflow-hidden border-l p-3"
      >
        <p
          className="text-center text-xs font-semibold uppercase tracking-wide"
          style={{ color: accent }}
        >
          {template.enabled ? "Active" : "Paused"}
        </p>
        <div className="absolute inset-x-3 bottom-3 flex h-[67%] min-h-0 flex-col gap-2">
          <button
            type="button"
            aria-pressed={!template.enabled}
            aria-label={`Pause ${template.name}`}
            onClick={() => {
              if (!template.enabled) return;
              onSetEnabled({
                id: template.id,
                enabled: false,
                name: template.name,
              });
            }}
            className={cn(
              "flex min-h-0 flex-1 w-full items-center justify-center rounded-xl border transition-colors [&_svg]:size-8",
              template.enabled
                ? "border-[var(--line)] bg-card text-[var(--secondary-foreground)] hover:border-[var(--brand-red)]"
                : "border-[var(--brand-red)] bg-[var(--brand-red)] text-white",
            )}
          >
            <Pause className="fill-current" />
          </button>
          <button
            type="button"
            aria-pressed={template.enabled}
            aria-label={`Turn on ${template.name}`}
            onClick={() => {
              if (template.enabled) return;
              onSetEnabled({
                id: template.id,
                enabled: true,
                name: template.name,
              });
            }}
            className={cn(
              "flex min-h-0 flex-1 w-full items-center justify-center rounded-xl border transition-colors [&_svg]:size-8",
              template.enabled
                ? "border-[var(--brand-jade)] bg-[var(--brand-jade)] text-white"
                : "border-[var(--line)] bg-card text-[var(--secondary-foreground)] hover:border-[var(--brand-jade)]",
            )}
          >
            <Play className="fill-current" />
          </button>
        </div>
      </aside>
    </article>
  );
}

export function TemplatesScreen() {
  const queryClient = useQueryClient();
  const templates = useQuery({
    queryKey: ["templates"],
    queryFn: () => getTemplates(),
    retry: false,
  });
  const [form, setForm] = useState<FormState>(emptyForm());
  const [panel, setPanel] = useState<"list" | "form">("list");
  const [leaderOid, setLeaderOid] = useState("");
  const [managerOid, setManagerOid] = useState("");
  const [imagePanel, setImagePanel] = useState(false);
  const [imageUrl, setImageUrl] = useState("");
  const [testDraft, setTestDraft] = useState<TestDraft | null>(null);
  const currentUser = useQuery({
    queryKey: ["current-user"],
    queryFn: () => getCurrentUser(),
    enabled: import.meta.env.DEV,
    retry: false,
  });
  const bodyField = useRef<EmailBodyEditorHandle>(null);
  const { emails, invalid: ccInvalid } = parseNotifyList(form.recipientText);
  const toParsed = parseNotifyList(form.toText);
  const toEmails = toParsed.emails.filter(isEmailAddress);
  const toInvalid = [
    ...toParsed.invalid,
    ...toParsed.emails.filter((item) => !isEmailAddress(item)),
  ];
  const invalid = isLocationKind(form.kind) ? toInvalid : ccInvalid;
  const years = parseYears(form.anniversaryYearsText);
  const canSave =
    form.id != null &&
    form.name.trim().length > 0 &&
    form.emailSubject.trim().length > 0 &&
    form.emailBody.trim().length > 0 &&
    /^\d{2}:\d{2}$/.test(normalizeSendAt(form.sendAt)) &&
    invalid.length === 0 &&
    (form.kind !== "ceo_anniversary" || years.length > 0);

  const grouped = useMemo(() => {
    const groups: Record<TemplateKind, EmailTemplate[]> = {
      employee_day_of: [],
      manager_monthly: [],
      bll_monthly: [],
      location_monthly: [],
      ceo_anniversary: [],
    };
    for (const template of templates.data ?? []) {
      groups[template.kind]?.push(template);
    }
    return groups;
  }, [templates.data]);
  const visibleTemplates = grouped[form.kind] ?? [];
  const ceoMarks = useQuery({
    queryKey: ["ceo-year-marks", years, form.daysBeforeMonthStart],
    queryFn: () =>
      getCeoYearMarks({
        data: {
          years,
          daysBeforeMonthStart: form.daysBeforeMonthStart,
        },
      }),
    enabled: form.kind === "ceo_anniversary" && years.length > 0,
    retry: false,
  });
  const locationMarks = useQuery({
    queryKey: [
      "location-preview",
      form.milestoneTypes,
      form.daysBeforeMonthStart,
    ],
    queryFn: () =>
      getLocationPreview({
        data: {
          milestoneType: form.milestoneTypes,
          daysBeforeMonthStart: form.daysBeforeMonthStart,
        },
      }),
    enabled: form.kind === "location_monthly",
    retry: false,
  });
  const managerPreview = useQuery({
    queryKey: [
      "manager-preview",
      managerOid,
      form.milestoneTypes,
      form.daysBeforeMonthStart,
    ],
    queryFn: () =>
      getManagerPreview({
        data: {
          managerOid: managerOid || undefined,
          milestoneType: form.milestoneTypes,
          daysBeforeMonthStart: form.daysBeforeMonthStart,
        },
      }),
    enabled: panel === "form" && form.kind === "manager_monthly",
    placeholderData: keepPreviousData,
    retry: false,
  });
  const bllPreview = useQuery({
    queryKey: [
      "bll-preview",
      leaderOid,
      form.milestoneTypes,
      form.daysBeforeMonthStart,
    ],
    queryFn: () =>
      getBllPreview({
        data: {
          leaderOid: leaderOid || undefined,
          milestoneType: form.milestoneTypes,
          daysBeforeMonthStart: form.daysBeforeMonthStart,
        },
      }),
    enabled: panel === "form" && form.kind === "bll_monthly",
    placeholderData: keepPreviousData,
    retry: false,
  });
  const preview = useMemo(() => {
    const sample = previewPlaceholders(
      form.kind,
      formatDate,
      form.milestoneTypes,
    );
    const values =
      form.kind === "ceo_anniversary" && ceoMarks.data
        ? { ...sample, ...ceoMarks.data }
        : form.kind === "location_monthly" && locationMarks.data
          ? { ...sample, ...locationMarks.data }
          : form.kind === "bll_monthly" && bllPreview.data
            ? { ...sample, ...bllPreview.data }
            : form.kind === "manager_monthly" && managerPreview.data
              ? { ...sample, ...managerPreview.data }
              : sample;
    const selectedLeader = bllPreview.data?.leaders.find(
      (leader) => leader.associateOID === (bllPreview.data?.selectedOid ?? ""),
    );
    const selectedManager = managerPreview.data?.managers.find(
      (manager) =>
        manager.associateOID === (managerPreview.data?.selectedOid ?? ""),
    );
    const to = isCeoKind(form.kind)
      ? DEFAULT_CEO_EMAIL
      : form.kind === "location_monthly"
        ? toEmails.join(", ") || "Add recipient emails"
        : form.kind === "manager_monthly"
          ? selectedManager
            ? personOptionLabel(selectedManager)
            : "Select a manager"
          : form.kind === "bll_monthly"
            ? selectedLeader
              ? personOptionLabel(selectedLeader)
              : "Select a BL Leader"
            : "Employee work email";
    const cc =
      isFixedRecipientKind(form.kind) || isLocationKind(form.kind)
        ? []
        : [
            ...ROLE_CC.filter((item) => emails.includes(item.token)).map(
              (item) => item.label,
            ),
            ...emails.filter((email) => !ROLE_CC_TOKENS.has(email)),
          ];
    return {
      to,
      cc,
      subject: fillPlaceholders(
        form.emailSubject,
        values as Record<string, string | number | null | undefined>,
      ),
      body: fillPlaceholders(
        form.emailBody,
        values as Record<string, string | number | null | undefined>,
      ),
    };
  }, [
    emails,
    toEmails,
    form.emailBody,
    form.emailSubject,
    form.kind,
    form.milestoneTypes,
    ceoMarks.data,
    locationMarks.data,
    bllPreview.data,
    managerPreview.data,
  ]);

  const employeeOptions = useQuery({
    queryKey: ["employee-options"],
    queryFn: () => getEmployeeOptions(),
    enabled: testDraft?.kind === "employee_day_of",
    retry: false,
  });

  const testPersonOid = useMemo(() => {
    if (!testDraft) return "";
    if (testDraft.personOid) return testDraft.personOid;
    if (testDraft.kind !== "employee_day_of") return "";
    const tester = testDraft.to.trim().toLowerCase();
    return (
      employeeOptions.data?.find(
        (person) => person.email?.trim().toLowerCase() === tester,
      )?.associateOID ?? ""
    );
  }, [employeeOptions.data, testDraft]);

  const testMessage = useQuery({
    queryKey: [
      "template-test-preview",
      testDraft?.to,
      testDraft?.kind,
      testDraft?.ccEmails.join("\n"),
      testPersonOid,
      testDraft?.subject,
      testDraft?.body,
      testDraft?.emailMedia.map((item) => item.id).join(","),
    ],
    queryFn: () => {
      if (!testDraft) throw new Error("No test to preview");
      return prepareTemplateTest({
        data: {
          ...testPayload(testDraft),
          personOid: testPersonOid || undefined,
        },
      });
    },
    enabled: testDraft != null && isEmailAddress(testDraft.to.trim()),
    retry: false,
  });

  const testSend = useMutation({
    mutationFn: (draft: TestDraft) =>
      sendTemplateTest({
        data: {
          ...testPayload(draft),
          personOid: testPersonOid || undefined,
        },
      }),
    onSuccess: () => {
      toastAction("Test queued.");
      setTestDraft(null);
    },
    onError: (error) => {
      toastError(actionErrorMessage(error, "Could not send the test"));
    },
  });

  function openTest() {
    const known = currentUser.data?.email?.trim() ?? "";
    const personOid =
      form.kind === "manager_monthly"
        ? (managerPreview.data?.selectedOid ?? managerOid)
        : form.kind === "bll_monthly"
          ? (bllPreview.data?.selectedOid ?? leaderOid)
          : "";
    setTestDraft({
      to: known,
      kind: form.kind,
      ccEmails: isCeoKind(form.kind) || isLocationKind(form.kind) ? [] : emails,
      personOid,
      subject: preview.subject.startsWith("[TEST]")
        ? preview.subject
        : `[TEST] ${preview.subject}`,
      body: preview.body,
      emailMedia: pruneBodyMedia(form.emailBody, form.emailMedia),
    });
  }

  async function refresh() {
    await queryClient.invalidateQueries({ queryKey: ["templates"] });
  }

  const save = useMutation({
    mutationFn: () =>
      saveEmailTemplate({
        data: {
          id: form.id!,
          name: form.name.trim(),
          kind: form.kind,
          daysBeforeMonthStart: form.daysBeforeMonthStart,
          anniversaryYears: form.kind === "ceo_anniversary" ? years : [],
          toEmails: isLocationKind(form.kind) ? toEmails : [],
          ccEmails:
            isCeoKind(form.kind) || isLocationKind(form.kind) ? [] : emails,
          sendAt: normalizeSendAt(form.sendAt),
          emailSubject: form.emailSubject.trim(),
          emailBody: form.emailBody.trim(),
          emailMedia: pruneBodyMedia(form.emailBody, form.emailMedia),
        },
      }),
    onSuccess: async () => {
      toastAction("Template updated.");
      setForm(emptyForm(form.kind));
      setPanel("list");
      await refresh();
    },
    onError: (error) => {
      toastError(actionErrorMessage(error, "Could not save the template"));
    },
  });

  const setEnabled = useMutation({
    mutationFn: (input: { id: number; enabled: boolean; name: string }) =>
      setEmailTemplateEnabled({
        data: { id: input.id, enabled: input.enabled },
      }),
    onMutate: (input) => {
      void queryClient.cancelQueries({ queryKey: ["templates"] });
      const previousTemplates = queryClient.getQueryData<EmailTemplate[]>([
        "templates",
      ]);
      queryClient.setQueryData<EmailTemplate[]>(["templates"], (current) =>
        current?.map((template) =>
          template.id === input.id
            ? { ...template, enabled: input.enabled }
            : template,
        ),
      );
      toastAction(
        input.enabled ? `${input.name} is on.` : `${input.name} is paused.`,
      );
      return { previousTemplates };
    },
    onError: (error, _input, context) => {
      if (context?.previousTemplates) {
        queryClient.setQueryData(["templates"], context.previousTemplates);
      }
      toastError(actionErrorMessage(error, "Could not update that template"));
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["templates"] });
    },
  });

  function showList(kind: TemplateKind = form.kind) {
    setForm(emptyForm(kind));
    setImagePanel(false);
    setImageUrl("");
    setPanel("list");
  }

  function edit(template: EmailTemplate) {
    setForm({
      id: template.id,
      name: template.name,
      kind: template.kind,
      milestoneTypes: template.milestoneTypes,
      daysBeforeMonthStart: template.daysBeforeMonthStart,
      anniversaryYearsText: template.anniversaryYears.join(", "),
      toText: template.toEmails.join("\n"),
      recipientText: template.ccEmails.join("\n"),
      sendAt: normalizeSendAt(template.sendAt),
      emailSubject: template.emailSubject,
      emailBody: template.emailBody,
      emailMedia: template.emailMedia,
    });
    setImagePanel(false);
    setImageUrl("");
    setPanel("form");
  }

  function insertToken(field: "emailSubject" | "emailBody", token: string) {
    if (field === "emailBody") {
      bodyField.current?.insertText(token);
      return;
    }
    setForm((current) => {
      const value = current[field];
      const next = `${value}${value.endsWith(" ") || value.length === 0 ? "" : " "}${token}`;
      return { ...current, [field]: next };
    });
  }

  function chipClass(active = false) {
    return cn(
      "rounded-full border px-2 py-0.5 text-xs font-medium transition-colors",
      active
        ? "border-[var(--prime-cta-bg)] bg-[var(--prime-cta-bg)] text-[var(--prime-cta-fg)]"
        : "border-[var(--line)] bg-[var(--secondary)] text-[var(--secondary-foreground)] hover:border-[var(--prime-cta-bg)]",
    );
  }

  function tokenPills(field: "emailSubject" | "emailBody", extra?: ReactNode) {
    const tokens = PLACEHOLDERS[form.kind].filter((item) => {
      if (field !== "emailBody" && item.subject === false) return false;
      if (item.when && form.milestoneTypes !== item.when) return false;
      return true;
    });
    return (
      <div className="flex flex-wrap gap-1">
        {tokens.map((item) => (
          <button
            key={`${field}-${item.token}`}
            type="button"
            title={item.meaning}
            className={chipClass()}
            onClick={() => insertToken(field, item.token)}
          >
            {item.token}
          </button>
        ))}
        {extra}
      </div>
    );
  }

  function insertImageFromUrl() {
    const url = imageUrl.trim();
    if (!isAllowedImageUrl(url)) {
      toastError("Paste an http or https image or GIF link");
      return;
    }
    bodyField.current?.insertImage({
      alt: "image",
      token: url,
      displaySrc: url,
    });
    setImageUrl("");
    setImagePanel(false);
  }

  async function insertImageFiles(files: FileList | File[] | null) {
    const list = files ? [...files] : [];
    if (!list.length) return;
    try {
      const loaded = await Promise.all(list.map(readBodyImageFile));
      setForm((current) => ({
        ...current,
        emailMedia: [...current.emailMedia, ...loaded],
      }));
      for (const item of loaded) {
        bodyField.current?.insertImage({
          alt: item.name,
          token: mediaSrc(item.id),
          displaySrc: item.src,
        });
      }
      setImagePanel(false);
    } catch (error) {
      toastError(actionErrorMessage(error, "Could not add that image"));
    }
  }

  function insertRecipientToken(token: string) {
    setForm((current) => {
      const { emails } = parseNotifyList(current.recipientText);
      if (emails.includes(token)) return current;
      const next = current.recipientText.trim();
      return {
        ...current,
        recipientText: next ? `${next}\n${token}` : token,
      };
    });
  }

  function recipientPills() {
    if (isFixedRecipientKind(form.kind)) return null;
    const selected = new Set(emails);
    const pills =
      form.kind === "bll_monthly"
        ? ROLE_CC.filter((item) => item.token === "{{ceoEmail}}")
        : ROLE_CC;
    return (
      <div className="flex flex-wrap gap-1">
        {pills.map((item) => (
          <button
            key={item.token}
            type="button"
            title={item.meaning}
            aria-pressed={selected.has(item.token)}
            className={chipClass(selected.has(item.token))}
            onClick={() => insertRecipientToken(item.token)}
          >
            {item.label}
          </button>
        ))}
      </div>
    );
  }

  return (
    <AppShell
      heading="Email templates"
      title="These notes are fixed: two employee notes, two manager reports, two business line leader reports, two location reports, and CEO milestones. Edit the wording; nothing is mailed yet."
    >
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-hidden">
        <nav className="shrink-0" aria-label="Template kinds">
          <div
            role="tablist"
            className="flex rounded-xl border border-[var(--line)] bg-card p-1 shadow-sm"
          >
            {KINDS.map((kind) => {
              const copy = TEMPLATE_KIND_COPY[kind];
              const selected = form.kind === kind;
              return (
                <button
                  key={kind}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  title={copy.label}
                  onClick={() => showList(kind)}
                  className={cn(
                    "min-w-0 flex-1 rounded-lg px-2 py-2 text-center text-sm font-semibold transition-colors",
                    selected
                      ? "bg-[var(--brand-orange)] text-white shadow-sm"
                      : "text-[var(--brand-ink)] hover:bg-[var(--brand-tint-25)]",
                  )}
                >
                  <span className="block truncate">{copy.tab}</span>
                </button>
              );
            })}
          </div>
        </nav>

        {panel === "list" ? (
          <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-[var(--line)] bg-card shadow-sm">
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--line)] px-5 py-4">
              <div>
                <h2 className="text-lg font-semibold text-[var(--brand-ink)]">
                  {TEMPLATE_KIND_COPY[form.kind].label}
                </h2>
                <p className="mt-0.5 text-sm text-[var(--sea-ink-soft)]">
                  {TEMPLATE_KIND_COPY[form.kind].blurb}
                </p>
              </div>
            </div>
            <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-4">
              {templates.isPending ? (
                <p className="text-sm text-[var(--sea-ink-soft)]">
                  Loading templates…
                </p>
              ) : null}
              {templates.isError ? (
                <div className="space-y-3">
                  <p className="text-sm text-destructive" role="alert">
                    {templates.error instanceof Error
                      ? templates.error.message
                      : "Could not load templates"}
                  </p>
                  <Button variant="outline" onClick={() => templates.refetch()}>
                    Try again
                  </Button>
                </div>
              ) : null}
              {templates.data ? (
                visibleTemplates.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-[var(--line)] bg-[var(--brand-tint-25)] p-6 text-sm text-[var(--sea-ink-soft)]">
                    <p>
                      Could not load the{" "}
                      {TEMPLATE_KIND_COPY[form.kind].label.toLowerCase()} notes.
                    </p>
                  </div>
                ) : (
                  visibleTemplates.map((template) => (
                    <TemplateCard
                      key={template.id}
                      template={template}
                      className="h-[33%] min-h-min shrink-0"
                      busy={
                        setEnabled.isPending &&
                        setEnabled.variables?.id === template.id
                      }
                      onEdit={edit}
                      onSetEnabled={(input) => setEnabled.mutate(input)}
                    />
                  ))
                )
              ) : null}
            </div>
          </section>
        ) : (
          <form
            className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-[var(--line)] bg-card shadow-sm"
            onSubmit={(event) => {
              event.preventDefault();
              if (canSave && !save.isPending) save.mutate();
            }}
          >
            <div className="grid min-h-0 flex-1 lg:grid-cols-2">
              <div className="min-h-0 space-y-4 overflow-auto p-5">
                <div className="space-y-1">
                  <Label htmlFor="template-name" className="sr-only">
                    Name
                  </Label>
                  <Input
                    id="template-name"
                    value={form.name}
                    onChange={(event) =>
                      setForm({ ...form, name: event.target.value })
                    }
                    className="h-auto border-0 bg-transparent px-0 text-2xl font-semibold shadow-none focus-visible:ring-0"
                  />
                  <p className="text-sm text-[var(--sea-ink-soft)]">
                    {templateBlurb(form.kind, form.milestoneTypes)}
                  </p>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="send-at">Time (ET)</Label>
                    <Input
                      id="send-at"
                      type="time"
                      step={60}
                      value={form.sendAt}
                      onChange={(event) =>
                        setForm({
                          ...form,
                          sendAt: normalizeSendAt(event.target.value),
                        })
                      }
                      className="bg-card"
                      required
                    />
                  </div>
                  {form.kind === "employee_day_of" ? null : (
                    <div className="space-y-1.5">
                      <Label htmlFor="lead-days">Days before month</Label>
                      <Input
                        id="lead-days"
                        type="number"
                        min={0}
                        max={28}
                        value={form.daysBeforeMonthStart}
                        onChange={(event) =>
                          setForm({
                            ...form,
                            daysBeforeMonthStart:
                              Number(event.target.value) || 0,
                          })
                        }
                        className="bg-card"
                      />
                    </div>
                  )}
                  {form.kind === "ceo_anniversary" ? (
                    <div className="space-y-1.5 sm:col-span-2">
                      <Label htmlFor="year-marks">Milestones</Label>
                      <Input
                        id="year-marks"
                        value={form.anniversaryYearsText}
                        onChange={(event) =>
                          setForm({
                            ...form,
                            anniversaryYearsText: event.target.value,
                          })
                        }
                        placeholder="1, 5, 10, 15, 20, 25, 30"
                        className="bg-card"
                      />
                    </div>
                  ) : null}
                </div>
                {isLocationKind(form.kind) ? (
                  <div className="space-y-1.5">
                    <Label htmlFor="to-recipients">To</Label>
                    <Textarea
                      id="to-recipients"
                      value={form.toText}
                      onChange={(event) =>
                        setForm({
                          ...form,
                          toText: event.target.value,
                        })
                      }
                      placeholder="one address per line"
                      className="min-h-16 bg-card"
                    />
                    {toInvalid.length > 0 ? (
                      <p className="text-xs text-destructive">
                        Not an email: {toInvalid.join(", ")}
                      </p>
                    ) : null}
                  </div>
                ) : null}
                {isFixedRecipientKind(form.kind) ||
                isLocationKind(form.kind) ? null : (
                  <div className="space-y-1.5">
                    <Label htmlFor="recipients">CC</Label>
                    {recipientPills()}
                    <Textarea
                      id="recipients"
                      value={form.recipientText}
                      onChange={(event) =>
                        setForm({
                          ...form,
                          recipientText: event.target.value,
                        })
                      }
                      placeholder="optional extra addresses"
                      className="min-h-16 bg-card"
                    />
                    {ccInvalid.length > 0 ? (
                      <p className="text-xs text-destructive">
                        Not an email: {ccInvalid.join(", ")}
                      </p>
                    ) : null}
                  </div>
                )}
                <div className="space-y-1.5">
                  <Label htmlFor="template-subject">Subject</Label>
                  {tokenPills("emailSubject")}
                  <Input
                    id="template-subject"
                    value={form.emailSubject}
                    onChange={(event) =>
                      setForm({ ...form, emailSubject: event.target.value })
                    }
                    className="bg-card"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="template-body">Body</Label>
                  {tokenPills(
                    "emailBody",
                    <button
                      type="button"
                      aria-pressed={imagePanel}
                      title="Insert an image or GIF into the body"
                      className={chipClass(imagePanel)}
                      onClick={() => setImagePanel((open) => !open)}
                    >
                      Image / GIF
                    </button>,
                  )}
                  {imagePanel ? (
                    <div className="flex flex-col gap-2 rounded-md border border-[var(--line)] bg-[var(--brand-tint-25)] p-2 sm:flex-row sm:items-center">
                      <Input
                        type="url"
                        value={imageUrl}
                        onChange={(event) => setImageUrl(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") {
                            event.preventDefault();
                            insertImageFromUrl();
                          }
                        }}
                        placeholder="https://… image or GIF"
                        aria-label="Image or GIF URL"
                        className="bg-card"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="shrink-0"
                        onClick={insertImageFromUrl}
                      >
                        Insert URL
                      </Button>
                      <Label
                        htmlFor="template-body-image"
                        className={`${chipClass()} cursor-pointer`}
                      >
                        Choose file
                      </Label>
                      <input
                        id="template-body-image"
                        type="file"
                        accept={BODY_IMAGE_ACCEPT}
                        multiple
                        className="sr-only"
                        onChange={(event) => {
                          void insertImageFiles(event.target.files);
                          event.target.value = "";
                        }}
                      />
                    </div>
                  ) : null}
                  <EmailBodyEditor
                    id="template-body"
                    ref={bodyField}
                    value={form.emailBody}
                    media={form.emailMedia}
                    onChange={(emailBody) =>
                      setForm((current) => ({ ...current, emailBody }))
                    }
                    onFiles={(files) => void insertImageFiles(files)}
                  />
                  <p className="text-xs text-[var(--sea-ink-soft)]">
                    GIFs play in the body. Drag the orange corner to resize.
                  </p>
                </div>
              </div>
              <EmailPreviewFrame
                subject={preview.subject}
                body={preview.body}
                media={form.emailMedia}
                to={preview.to}
                toControl={
                  form.kind === "bll_monthly" &&
                  (bllPreview.data?.leaders.length ?? 0) > 0 ? (
                    <PreviewToSelect
                      label="Preview BL Leader"
                      people={bllPreview.data?.leaders ?? []}
                      value={bllPreview.data?.selectedOid ?? leaderOid}
                      onChange={setLeaderOid}
                    />
                  ) : form.kind === "manager_monthly" &&
                    (managerPreview.data?.managers.length ?? 0) > 0 ? (
                    <PreviewToSelect
                      label="Preview manager"
                      people={managerPreview.data?.managers ?? []}
                      value={managerPreview.data?.selectedOid ?? managerOid}
                      onChange={setManagerOid}
                    />
                  ) : undefined
                }
                cc={preview.cc}
                hint={
                  form.kind === "ceo_anniversary"
                    ? "Everyone marking a chosen milestone in the coming month. Nothing is sent."
                    : form.kind === "bll_monthly"
                      ? "Preview for the selected BL Leader. Nothing is sent."
                      : form.kind === "manager_monthly"
                        ? "Preview for the selected manager. Nothing is sent."
                        : form.kind === "location_monthly"
                          ? "Everyone that month, grouped by state. REMOT is Remote; unmatched codes are Unknown. Nothing is sent."
                          : "Sample wording. Nothing is sent."
                }
              />
            </div>
            <div className="flex shrink-0 flex-wrap items-center justify-end gap-3 border-t border-[var(--line)] bg-card px-5 py-4">
              <div className="flex flex-wrap justify-end gap-2">
                {import.meta.env.DEV ? (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => openTest()}
                    disabled={
                      testSend.isPending ||
                      currentUser.isLoading ||
                      preview.subject.trim().length === 0 ||
                      preview.body.trim().length === 0
                    }
                  >
                    Send Test Email
                  </Button>
                ) : null}
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => showList()}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={!canSave || save.isPending}>
                  {save.isPending ? "Saving…" : "Save template"}
                </Button>
              </div>
            </div>
          </form>
        )}
      </div>
      {import.meta.env.DEV && testDraft ? (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && !testSend.isPending) setTestDraft(null);
          }}
        >
          <DialogContent className="max-h-[min(90vh,880px)] max-w-3xl overflow-y-auto">
            <DialogHeader>
              <DialogTitle>Send Test Email</DialogTitle>
              <DialogDescription>
                This is the Service Bus message. Nothing is queued until you
                confirm.
                {isCeoKind(testDraft.kind) || isLocationKind(testDraft.kind)
                  ? " This template has no CC in production."
                  : " CC uses the same hierarchy as production."}
              </DialogDescription>
            </DialogHeader>
            <dl className="space-y-3 text-sm">
              <div className="space-y-1">
                <dt className="text-xs font-semibold uppercase tracking-wide text-[var(--sea-ink-soft)]">
                  To
                </dt>
                <dd>
                  {isEmailAddress((currentUser.data?.email ?? "").trim()) ? (
                    <span className="text-[var(--brand-ink)]">
                      {testMessage.data?.Recipients.join(", ") ??
                        testDraft.to.trim()}
                    </span>
                  ) : (
                    <Input
                      value={testDraft.to}
                      onChange={(event) =>
                        setTestDraft((current) =>
                          current
                            ? { ...current, to: event.target.value }
                            : current,
                        )
                      }
                      placeholder="name@primeeng.com"
                      autoComplete="email"
                    />
                  )}
                </dd>
              </div>
              {testDraft.kind === "employee_day_of" &&
              (employeeOptions.data?.length ?? 0) > 0 ? (
                <div className="space-y-1">
                  <dt className="text-xs font-semibold uppercase tracking-wide text-[var(--sea-ink-soft)]">
                    Hierarchy
                  </dt>
                  <dd>
                    <PreviewToSelect
                      label="Employee to resolve CC from"
                      people={employeeOptions.data ?? []}
                      value={testPersonOid}
                      onChange={(oid) =>
                        setTestDraft((current) =>
                          current ? { ...current, personOid: oid } : current,
                        )
                      }
                    />
                  </dd>
                </div>
              ) : null}
              <div className="space-y-1">
                <dt className="text-xs font-semibold uppercase tracking-wide text-[var(--sea-ink-soft)]">
                  CC
                </dt>
                <dd className="text-[var(--brand-ink)]">
                  {testMessage.data
                    ? testMessage.data.CcRecipients.length
                      ? testMessage.data.CcRecipients.join(", ")
                      : "None"
                    : "None"}
                  {testMessage.data?.resolvedFor ? (
                    <p className="mt-1 text-xs text-[var(--sea-ink-soft)]">
                      Resolved from{" "}
                      {personOptionLabel(testMessage.data.resolvedFor)}.
                    </p>
                  ) : null}
                </dd>
              </div>
              <div className="space-y-1">
                <dt className="text-xs font-semibold uppercase tracking-wide text-[var(--sea-ink-soft)]">
                  Subject
                </dt>
                <dd className="text-[var(--brand-ink)]">
                  {testMessage.data?.Subject ?? testDraft.subject}
                </dd>
              </div>
              <div className="space-y-1">
                <dt className="text-xs font-semibold uppercase tracking-wide text-[var(--sea-ink-soft)]">
                  Body
                </dt>
                <dd>
                  {testMessage.data ? (
                    <iframe
                      title="Service Bus email body"
                      sandbox="allow-same-origin"
                      srcDoc={testMessage.data.Body}
                      className="h-72 w-full border border-[var(--line)] bg-[#eef0f6]"
                    />
                  ) : testMessage.isError ? (
                    <p className="text-sm text-destructive">
                      {actionErrorMessage(
                        testMessage.error,
                        "Could not build the test message",
                      )}
                    </p>
                  ) : isEmailAddress(testDraft.to.trim()) ? (
                    <p className="text-sm text-[var(--sea-ink-soft)]">
                      Preparing the body…
                    </p>
                  ) : (
                    <p className="text-sm text-[var(--sea-ink-soft)]">
                      Enter an email to build the body.
                    </p>
                  )}
                </dd>
              </div>
            </dl>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setTestDraft(null)}
                disabled={testSend.isPending}
              >
                Cancel
              </Button>
              <Button
                type="button"
                onClick={() => testSend.mutate(testDraft)}
                disabled={
                  testSend.isPending ||
                  !isEmailAddress(testDraft.to.trim()) ||
                  testMessage.isFetching ||
                  !testMessage.data
                }
              >
                {testSend.isPending ? "Sending test…" : "Queue test"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}
    </AppShell>
  );
}
