/* Grant the Prime Pulse App Service managed identity access to atg-requirements
   and analytics-prod. Identity name: App Service > Identity > User assigned
   (id-primereq-prototype-prime-pulse). Run as a database admin (Entra) in each database. */
/* In analytics-prod, grant reader only:
IF DATABASE_PRINCIPAL_ID(N'id-primereq-prototype-prime-pulse') IS NULL
	CREATE USER [id-primereq-prototype-prime-pulse] FROM EXTERNAL PROVIDER;
ALTER ROLE db_datareader ADD MEMBER [id-primereq-prototype-prime-pulse];
*/
IF DATABASE_PRINCIPAL_ID(N'id-primereq-prototype-prime-pulse') IS NULL
	CREATE USER [id-primereq-prototype-prime-pulse] FROM EXTERNAL PROVIDER;
GO
ALTER ROLE db_datareader ADD MEMBER [id-primereq-prototype-prime-pulse];
ALTER ROLE db_datawriter ADD MEMBER [id-primereq-prototype-prime-pulse];
ALTER ROLE db_ddladmin ADD MEMBER [id-primereq-prototype-prime-pulse];
GO
SELECT r.name AS role_name, m.name AS member_name
FROM sys.database_role_members AS rm
JOIN sys.database_principals AS r ON r.principal_id = rm.role_principal_id
JOIN sys.database_principals AS m ON m.principal_id = rm.member_principal_id
WHERE m.name = N'id-primereq-prototype-prime-pulse';
GO
