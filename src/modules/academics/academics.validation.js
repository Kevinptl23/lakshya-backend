import { z } from 'zod';
import { nonEmpty, queryBoolean } from '../../core/validators.js';

// "2026-04-01" → Date at UTC midnight
const isoDate = z.iso.date('Use the format YYYY-MM-DD').transform((s) => new Date(`${s}T00:00:00.000Z`));

const yearLabel = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}$/, 'Use the format 2026-27')
  .refine((label) => {
    const [first, second] = label.split('-').map(Number);
    return (first + 1) % 100 === second;
  }, 'Second year must follow the first (e.g. 2026-27)');

// ── Academic years ──
export const createAcademicYearSchema = z
  .object({
    label: yearLabel,
    startDate: isoDate,
    endDate: isoDate,
    isCurrent: z.boolean().optional(),
  })
  .strict();

export const updateAcademicYearSchema = nonEmpty(
  z.object({ label: yearLabel.optional(), startDate: isoDate.optional(), endDate: isoDate.optional() }).strict(),
);

// ── Classes ──
const division = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9]{1,5}$/, 'Division must be 1-5 letters/numbers (e.g. A)');

const divisions = z
  .array(division)
  .min(1, 'Add at least one division')
  .max(26)
  .refine((list) => new Set(list).size === list.length, 'Divisions must be unique');

const className = z.string().trim().min(1, 'Class name is required').max(40);

export const listClassesQuery = z.object({ active: queryBoolean.optional() }).strict();

export const createClassSchema = z
  .object({
    name: className,
    order: z.number().int().min(0).max(100),
    divisions,
    active: z.boolean().optional(),
  })
  .strict();

export const updateClassSchema = nonEmpty(
  z
    .object({
      name: className.optional(),
      order: z.number().int().min(0).max(100).optional(),
      divisions: divisions.optional(),
      active: z.boolean().optional(),
    })
    .strict(),
);

export const reorderClassesSchema = z
  .object({
    ids: z
      .array(z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id'))
      .min(1)
      .refine((ids) => new Set(ids).size === ids.length, 'Each class can appear only once'),
  })
  .strict();
