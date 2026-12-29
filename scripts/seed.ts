import 'dotenv/config';
import { hashPassword } from '../src/server/auth.ts';
import { db } from '../src/server/db.ts';
import { READING_SLOTS } from '../src/shared/glucose.ts';

/**
 * Optional CLI seed script for local / Docker PostgreSQL evaluation.
 * Usage: npx tsx scripts/seed.ts
 */
async function seed() {
  await db.init();

  const patientEmail = 'patient@sweety.local';
  const doctorEmail = 'doctor@sweety.local';
  const passwordHash = await hashPassword('sweety1234');

  const existingPatient = await db.queryOne<{ id: number }>(
    'SELECT id FROM users WHERE email = $1',
    [patientEmail]
  );

  let patientId: number;
  if (existingPatient) {
    patientId = Number(existingPatient.id);
  } else {
    const inserted = await db.queryOne<{ id: number }>(
      `INSERT INTO users (name, email, password_hash, role)
       VALUES ($1, $2, $3, 'patient')
       RETURNING id`,
      ['Asha Verma', patientEmail, passwordHash]
    );
    patientId = Number(inserted!.id);
  }

  const existingDoctor = await db.queryOne<{ id: number }>(
    'SELECT id FROM users WHERE email = $1',
    [doctorEmail]
  );

  let doctorId: number;
  if (existingDoctor) {
    doctorId = Number(existingDoctor.id);
  } else {
    const inserted = await db.queryOne<{ id: number }>(
      `INSERT INTO users (name, email, password_hash, role)
       VALUES ($1, $2, $3, 'doctor')
       RETURNING id`,
      ['Dr. Meera Nair', doctorEmail, passwordHash]
    );
    doctorId = Number(inserted!.id);
  }

  await db.execute(
    `INSERT INTO doctor_patients (doctor_id, patient_id)
     VALUES ($1, $2)
     ON CONFLICT (doctor_id, patient_id) DO NOTHING`,
    [doctorId, patientId]
  );

  // Seed 45 days of realistic readings up through today
  const baseValues = [94, 134, 122, 108];
  const today = new Date();
  for (let offset = 45; offset >= 0; offset--) {
    const d = new Date(today);
    d.setDate(today.getDate() - offset);
    const dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

    for (let s = 0; s < READING_SLOTS.length; s++) {
      // Leave 1 slot blank on some days for realism
      if (offset === 0 && s === 3) continue;
      if (offset % 5 === 0 && s === 2) continue;
      const variance = ((offset * 7 + s * 13) % 29) - 12;
      const val = Math.max(40, Math.min(600, baseValues[s] + variance));
      await db.execute(
        `INSERT INTO readings (user_id, reading_date, slot, value, notes)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (user_id, reading_date, slot) DO NOTHING`,
        [patientId, dateStr, READING_SLOTS[s], val, offset === 0 && s === 0 ? 'Before morning tea' : null]
      );
    }
  }

  console.log('Seed complete:');
  console.log(`  Patient login: ${patientEmail} / sweety1234`);
  console.log(`  Doctor login:  ${doctorEmail} / sweety1234`);
  await db.close();
}

seed().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
