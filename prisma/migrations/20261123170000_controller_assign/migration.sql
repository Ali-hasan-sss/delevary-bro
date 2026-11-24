INSERT INTO "role_permissions" ("role_id", "permission_id")
SELECT roles.id, permissions.id
FROM "roles"
JOIN "permissions" ON permissions.key = 'dispatch.assign'
WHERE roles.key = 'CONTROLLER'
ON CONFLICT DO NOTHING;
