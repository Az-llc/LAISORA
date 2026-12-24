const SECRET_FIELD_STEMS: Readonly<Record<string, readonly string[]>> = {
  key: ["api[_-]?key", "private[_-]?key", "access[_-]?key"],
  token: ["token"],
  secret: ["secret"],
  password: ["password"],
  passwd: ["passwd"],
  credential: ["credentials?"],
  auth: ["authorization"],
  cookie: ["cookie"],
  session: [],
};
const SECRET_TOKEN_SHAPES: readonly (readonly [prefix: string, body: string])[] = [
  ["sk-", "[A-Za-z0-9_-]{8,}"],
  ["sk_(?:live|test)_", "[A-Za-z0-9]{10,}"],
  ["gh[pousr]_", "[A-Za-z0-9]{20,}"],
  ["github_pat_", "[A-Za-z0-9_]{20,}"],
  ["glpat-", "[A-Za-z0-9_.-]{20,}"],
  ["xox[abprs]-", "[A-Za-z0-9-]{10,}"],
  ["xapp-", "[A-Za-z0-9-]{10,}"],
  ["AKIA", "[0-9A-Z]{16}"],
  ["AIza", "[0-9A-Za-z_-]{30,}"],
  ["hf_", "[A-Za-z0-9]{20,}"],
  ["npm_", "[A-Za-z0-9]{20,}"],
  [String.raw`ya29\.`, "[A-Za-z0-9_.-]{20,}"],
  ["eyJ", String.raw`[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*`],
];
const TOKEN_START = "(?<![A-Za-z0-9])";

export const SECRET_FIELD_NAME = new RegExp(Object.keys(SECRET_FIELD_STEMS).join("|"), "i");
export const SECRET_FIELD_IN_TEXT = `(?:${Object.values(SECRET_FIELD_STEMS).flat().join("|")})`;
export const SECRET_TOKEN_PREFIX = new RegExp(`${TOKEN_START}(?:${SECRET_TOKEN_SHAPES.map(([prefix]) => prefix).join("|")})`);
export const SECRET_TOKENS = new RegExp(`${TOKEN_START}(?:${SECRET_TOKEN_SHAPES.map(([prefix, body]) => prefix + body).join("|")})`, "g");
