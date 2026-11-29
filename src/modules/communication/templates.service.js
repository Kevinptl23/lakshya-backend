import Handlebars from 'handlebars';
import { EmailTemplate } from '../../models/index.js';
import { audit } from '../../core/audit.js';
import { badRequest, notFound } from '../../core/errors.js';
import { cleanEmailHtml } from '../../lib/html.js';
import { DEFAULT_TEMPLATES, DEFAULT_TEMPLATE_MAP } from './defaultTemplates.js';
import { render } from './email.service.js';

/**
 * Email templates as the admin sees them: the built-in ones, each possibly edited
 * (the edited copy is stored in the database), plus templates the school added itself.
 */
function toDTO(saved, builtIn) {
  const t = saved ?? builtIn;
  return {
    key: t.key,
    name: t.name,
    description: t.description ?? '',
    subject: t.subject,
    html: t.html,
    variables: t.variables ?? builtIn?.variables ?? [],
    category: t.category,
    active: saved ? saved.active : true,
    builtIn: Boolean(builtIn), // built-in templates can be edited and reset, not deleted
    customized: Boolean(saved && builtIn),
    updatedAt: saved?.updatedAt ?? null,
  };
}

export async function listTemplates() {
  const saved = new Map((await EmailTemplate.find().lean()).map((t) => [t.key, t]));
  const builtIn = DEFAULT_TEMPLATES.map((d) => toDTO(saved.get(d.key), d));
  const custom = [...saved.values()].filter((t) => !DEFAULT_TEMPLATE_MAP.has(t.key)).map((t) => toDTO(t, null));
  return [...builtIn, ...custom].map(({ html, ...rest }) => rest);
}

export async function getTemplateForAdmin(key) {
  const saved = await EmailTemplate.findOne({ key }).lean();
  const builtIn = DEFAULT_TEMPLATE_MAP.get(key);
  if (!saved && !builtIn) throw notFound('Template not found');
  return toDTO(saved, builtIn);
}

/** A template with a syntax error must never be saved (every email using it would fail). */
function assertCompiles(text, field) {
  try {
    Handlebars.precompile(text);
  } catch (err) {
    throw badRequest(`The ${field} has a placeholder error: ${String(err.message).split('\n')[0]}`, 'TEMPLATE_INVALID');
  }
}

export async function saveTemplate(key, data, ctx) {
  assertCompiles(data.subject, 'subject');
  assertCompiles(data.html, 'content');
  const builtIn = DEFAULT_TEMPLATE_MAP.get(key);
  const update = {
    ...data,
    html: cleanEmailHtml(data.html),
    category: builtIn?.category ?? data.category ?? 'announcement', // built-in categories never change
    isSystem: Boolean(builtIn),
    updatedBy: ctx.actor.id,
  };
  const before = await EmailTemplate.findOne({ key }).lean();
  await EmailTemplate.updateOne({ key }, { $set: update, $setOnInsert: { key, createdBy: ctx.actor.id } }, { upsert: true, runValidators: true });
  await audit(ctx, { action: 'email_template.save', entity: 'EmailTemplate', meta: { key }, before, after: update });
  return getTemplateForAdmin(key);
}

/** Built-in: back to the original text. Custom: deleted. */
export async function deleteTemplate(key, ctx) {
  const saved = await EmailTemplate.findOneAndDelete({ key }).lean();
  if (!saved) throw notFound(DEFAULT_TEMPLATE_MAP.has(key) ? 'This template already uses the original text' : 'Template not found');
  await audit(ctx, { action: 'email_template.delete', entity: 'EmailTemplate', entityId: saved._id, before: saved });
  return { message: DEFAULT_TEMPLATE_MAP.has(key) ? 'Template reset to the original text' : 'Template deleted' };
}

/** Preview with example values (missing placeholders show as [name]). */
export async function previewTemplate(key, { data = {} }) {
  const template = await getTemplateForAdmin(key);
  const sample = Object.fromEntries((template.variables ?? []).map((v) => [v, `[${v}]`]));
  const { subject, html } = await render({ template, data: { ...sample, ...data }, category: template.category });
  return { subject, html };
}
