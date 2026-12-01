import { registerDecorator, type ValidationOptions } from 'class-validator';

/**
 * Shared password policy: visible ASCII only (no whitespace/control chars),
 * must contain at least one letter and one digit. Length bounds (6–64) are
 * enforced by `@PasswordField()` so empty strings report `minLength` cleanly.
 */
const PASSWORD_POLICY_RE = /^(?=.*[A-Za-z])(?=.*\d)[\x21-\x7E]+$/;

export function IsPassword(
  validationOptions?: ValidationOptions,
): PropertyDecorator {
  return (object, propertyName) => {
    registerDecorator({
      propertyName: propertyName as string,
      name: 'isPassword',
      target: object.constructor,
      constraints: [],
      options: validationOptions,
      validator: {
        validate(value: unknown) {
          if (typeof value !== 'string') return false;
          if (value.length === 0) return true;
          return PASSWORD_POLICY_RE.test(value);
        },
        defaultMessage() {
          return '$property must contain both letters and numbers (no spaces)';
        },
      },
    });
  };
}
