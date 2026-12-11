import { ConflictException } from '@nestjs/common';
import { escapeRegex } from './regex.util.js';
import { toSlug } from './slug.util.js';

type Identity = { name: string; slug: string };
type IdentityUpdate = { name?: string; slug?: string };
type Conflict = { error: string; message: string };
type Lookup = (filter: Record<string, unknown>) => PromiseLike<unknown>;

async function renameIdentity(
  entity: Identity, dto: IdentityUpdate, id: string, findOne: Lookup, nameConflict: Conflict,
): Promise<void> {
  if (!dto.name) return;
  const name = dto.name.trim();
  if (await findOne({ name: { $regex: new RegExp(`^${escapeRegex(name)}$`, 'i') }, _id: { $ne: id } })) {
    throw new ConflictException(nameConflict);
  }
  entity.name = name;
  if (dto.slug) return;
  const slug = toSlug(name);
  if (!await findOne({ slug, _id: { $ne: id } })) entity.slug = slug;
}

/** Shared name/slug collision rules; caller retains its save and indexing lifecycle. */
export async function updateTaxonomyIdentity(
  entity: Identity, dto: IdentityUpdate, id: string, findOne: Lookup,
  conflicts: { name: Conflict; slug: Conflict },
): Promise<void> {
  await renameIdentity(entity, dto, id, findOne, conflicts.name);
  if (!dto.slug) return;
  const slug = toSlug(dto.slug);
  if (await findOne({ slug, _id: { $ne: id } })) throw new ConflictException(conflicts.slug);
  entity.slug = slug;
}
