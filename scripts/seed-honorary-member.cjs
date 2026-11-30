/* eslint-disable @typescript-eslint/no-require-imports */
/**
 * scripts/seed-honorary-member.cjs
 *
 * Adds one honorary member (HM-series number) as an account that goes through
 * the normal first sign-in: password -> surname check -> onboarding -> ID card.
 * Edit MEMBER below for the next one.
 *
 * The default-password formula needs a "UGyy" prefix, so an HM number would get
 * the guessable "HM0010000". Instead a random one-time password is generated and
 * printed once; hand it to the member privately.
 *
 * Dry run by default: runs the whole transaction, prints it, rolls back.
 *   node --env-file=.env.local scripts/seed-honorary-member.cjs
 *   node --env-file=.env.local scripts/seed-honorary-member.cjs --apply
 */

const { scrypt, randomBytes, randomUUID } = require("node:crypto");
const { Pool } = require("pg");

const MEMBER = {
  registrationNo: "HM001",
  fullName: "Prof. Sani Ahmed Yauta",
  surname: "Yauta", // what the member types at the first-sign-in identity check
  otherNames: "Sani Ahmed",
  sex: "M",
  stateOfOrigin: "Gombe",
  departmentName: "Honorary Member", // prints as DISCIPLINE on the ID card
};

// Random per run, e.g. GSU-1A2B3C4D5E6F; never stored in the repo.
function oneTimePassword() {
  return "GSU-" + randomBytes(6).toString("hex").toUpperCase();
}

// Same format as lib/password.ts: <hex scrypt-64>.<hex salt>
function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  return new Promise((resolve, reject) =>
    scrypt(password, salt, 64, (err, key) => (err ? reject(err) : resolve(`${key.toString("hex")}.${salt}`)))
  );
}

async function main() {
  const apply = process.argv.includes("--apply");
  const connectionString = process.env.DIRECT_URL || process.env.DATABASE_URL;
  if (!connectionString) throw new Error("Missing DIRECT_URL or DATABASE_URL");
  if (!/^HM\d+$/.test(MEMBER.registrationNo)) throw new Error("Honorary numbers must look like HM001");

  const isLocal = /localhost|127\.0\.0\.1/i.test(connectionString);
  const pool = new Pool({ connectionString, ssl: isLocal ? false : { rejectUnauthorized: false } });
  const db = await pool.connect();

  const password = oneTimePassword();
  const userId = randomUUID();
  const graduateId = randomUUID();

  try {
    await db.query("BEGIN");

    const existing = await db.query(
      `SELECT 1 FROM "user" WHERE registration_no = $1 UNION ALL SELECT 1 FROM graduate WHERE registration_no = $1`,
      [MEMBER.registrationNo]
    );
    if (existing.rowCount) throw new Error(`${MEMBER.registrationNo} already exists; nothing changed.`);

    await db.query(
      `INSERT INTO "user" (id, name, email, email_verified, role, banned, two_factor_enabled,
                           registration_no, default_password, account_status, created_at, updated_at)
       VALUES ($1, $2, NULL, false, 'user', false, false, $3, true, 'PENDING', now(), now())`,
      [userId, MEMBER.fullName, MEMBER.registrationNo]
    );

    await db.query(
      `INSERT INTO account (id, account_id, provider_id, user_id, password, created_at, updated_at)
       VALUES ($1, $2, 'credential', $2, $3, now(), now())`,
      [randomUUID(), userId, await hashPassword(password)]
    );

    await db.query(
      `INSERT INTO graduate (id, user_id, registration_no, full_name, surname, other_names, sex,
                             state_of_origin, department_name, source_sheet, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'honorary-seed', now(), now())`,
      [graduateId, userId, MEMBER.registrationNo, MEMBER.fullName, MEMBER.surname, MEMBER.otherNames,
        MEMBER.sex, MEMBER.stateOfOrigin, MEMBER.departmentName]
    );

    // Same state group the importer puts graduates in (slug of "<State> State Alumni"), when it exists.
    const stateSlug = `${MEMBER.stateOfOrigin.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-state-alumni`;
    const group = await db.query(
      `INSERT INTO group_member (id, group_id, graduate_id)
       SELECT $1, id, $2 FROM alumni_group WHERE slug = $3
       ON CONFLICT DO NOTHING RETURNING group_id`,
      [randomUUID(), graduateId, stateSlug]
    );

    const check = await db.query(
      `SELECT u.registration_no, u.name, u.account_status, u.default_password,
              g.surname, g.sex, g.state_of_origin, g.department_name,
              (SELECT count(*) FROM account a WHERE a.user_id = u.id AND a.provider_id = 'credential') AS credential_accounts
       FROM "user" u JOIN graduate g ON g.user_id = u.id WHERE u.id = $1`,
      [userId]
    );
    console.table(check.rows);
    console.log(group.rowCount ? `Added to group ${stateSlug}.` : `No ${stateSlug} group found; skipped.`);

    if (apply) {
      await db.query("COMMIT");
      console.log(`\nCreated ${MEMBER.registrationNo}. One-time password (shown once): ${password}`);
      console.log(`First sign-in asks for the surname: ${MEMBER.surname}`);
    } else {
      await db.query("ROLLBACK");
      console.log("\nDry run: rolled back. Re-run with --apply to create the member.");
    }
  } catch (error) {
    await db.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    db.release();
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
