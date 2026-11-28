import type { Context } from 'hono';
import { isFilterGroup, isValidTimeZone } from '../domain/index.js';
import type { FilterGroup } from '@flowtask/shared';

export const CURRENT_USER_TEMPLATE = '{{current_user}}';
export const UNSUPPORTED_PUBLIC_FILTER_CODE = 'UNSUPPORTED_PUBLIC_FILTER';
export const UNSUPPORTED_PUBLIC_FILTER_MESSAGE =
  'This view uses "Current user (me)" filters, which are not supported for public shares.';

function valueContainsTemplate(value: unknown, template: string): boolean {
  if (value === template) {
    return true;
  }

  if (Array.isArray(value)) {
    return value.some((item) => valueContainsTemplate(item, template));
  }

  if (value && typeof value === 'object') {
    return Object.values(value).some((item) => valueContainsTemplate(item, template));
  }

  return false;
}

export function smartViewUsesCurrentUserTemplate(filters: FilterGroup | null | undefined): boolean {
  if (!filters?.conditions?.length) {
    return false;
  }

  function walk(group: FilterGroup): boolean {
    for (const condition of group.conditions) {
      if (isFilterGroup(condition)) {
        if (walk(condition)) {
          return true;
        }
      } else if (valueContainsTemplate(condition.value, CURRENT_USER_TEMPLATE)) {
        return true;
      }
    }

    return false;
  }

  return walk(filters);
}

/**
 * The viewer's IANA timezone from the `X-Timezone` request header, used for
 * day/week/month boundaries and `{{now ± N}}` in filters. Invalid or missing
 * values fall back to UTC.
 */
export function readTimezoneHeader(c: Context): string | undefined {
  const raw = c.req.header('x-timezone')?.trim();
  return raw && raw.length <= 64 && isValidTimeZone(raw) ? raw : undefined;
}
