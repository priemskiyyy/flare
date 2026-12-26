import { isSensitiveKey } from "src/utils/isSensitiveKey";
import { expect, test } from "vitest";

test.each([
  "accessToken",
  "Authorization",
  "password",
  "passwd",
  "clientSecret",
  "cookie",
  "api_key",
  "apiKey",
  "API-KEY",
  "privateKey",
  "private_key",
  "access_key",
  "credentials",
  "bearer",
  "jwt",
  "sessionId",
  "session_id",
  "iban",
  "customerIBANNumber",
  "cvv2",
  "card_cvc",
  "otpCode",
  "ssn",
  "dbPwd",
  "passphrase",
  "cardNumber",
  "creditCard",
  "credit-card-number",
  "mnemonic",
  "seedPhrase",
  "connectionString",
])("%s names a credential", (key) => {
  expect(isSensitiveKey(key)).toBe(true);
});

test.each([
  "plan",
  "amount",
  "author",
  "path",
  "email",
  "session",
  "pin",
  "auth",
  "signature",
  "caliban",
  "photoType",
  "potpourri",
  "crossnumber",
  "creditCardType",
  "cardNumberFormatter",
])("%s does not", (key) => {
  expect(isSensitiveKey(key)).toBe(false);
});
