import { BadRequestException } from '@nestjs/common';
import { ValidationError, getMetadataStorage } from 'class-validator';
import { TParams, isTKey, t } from './i18n';

// Pengganti pesan default class-validator (Inggris, "email must be an
// email") di ValidationPipe global. Bentuk respons SENGAJA sama persis
// dengan bawaan Nest — BadRequestException dengan `message: string[]` —
// biar errorMessage() di FE (lib/toast.ts) tetap jalan apa adanya.
//
// Tiap constraint → errors.validation.<nama constraint>, {field} = label
// dari errors.fields.<property> (kalau ada) atau nama property mentah,
// argumen constraint (min/max/values/…) jadi placeholder. Opsi `message`
// custom di DTO boleh berupa key i18n (mis. 'errors.validation.acceptTerms')
// — kalau key-nya dikenal, diterjemahkan; teks biasa dibiarkan apa adanya.

function constraintArgs(target: object | undefined, property: string, name: string): unknown[] {
  if (!target) return [];
  const metas = getMetadataStorage().getTargetValidationMetadatas(target.constructor, '', true, false);
  const meta = metas.find((m) => m.propertyName === property && (m.name ?? m.type) === name);
  return meta?.constraints ?? [];
}

function fmt(v: unknown): string {
  if (Array.isArray(v)) return v.map((x) => (x === null ? 'null' : String(x))).join(', ');
  if (v instanceof RegExp) return v.source;
  return String(v);
}

function paramsFor(name: string, args: unknown[]): TParams {
  const [a, b] = args;
  switch (name) {
    case 'minLength':
    case 'min':
    case 'arrayMinSize':
      return { min: fmt(a) };
    case 'maxLength':
    case 'max':
    case 'arrayMaxSize':
      return { max: fmt(a) };
    case 'length':
      return { min: fmt(a), max: b == null ? '∞' : fmt(b) };
    case 'isIn':
      return { values: fmt(a) };
    case 'isEnum':
      return { values: a && typeof a === 'object' ? Object.values(a as object).join(', ') : '' };
    case 'equals':
      return { value: fmt(a) };
    default:
      return {};
  }
}

function fieldLabel(property: string, path: string): string {
  const key = `errors.fields.${property}`;
  const label = isTKey(key) ? t(key) : property;
  return path ? `${path}.${label}` : label;
}

function collect(errors: ValidationError[], path: string, out: string[]) {
  for (const err of errors) {
    if (err.constraints) {
      const field = fieldLabel(err.property, path);
      for (const [name, raw] of Object.entries(err.constraints)) {
        // Pesan custom dari DTO yang berupa key i18n.
        if (isTKey(raw)) {
          out.push(t(raw, { field }));
          continue;
        }
        const key = `errors.validation.${name}`;
        const params = { field, ...paramsFor(name, constraintArgs(err.target, err.property, name)) };
        out.push(isTKey(key) ? t(key, params) : t('errors.validation.default', params));
      }
    }
    if (err.children?.length) {
      collect(err.children, path ? `${path}.${err.property}` : err.property, out);
    }
  }
}

export function i18nValidationExceptionFactory(errors: ValidationError[]): BadRequestException {
  const messages: string[] = [];
  collect(errors, '', messages);
  return new BadRequestException(messages);
}
