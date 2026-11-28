// Spec-only: builds an unsigned JWT that JwtToken can parse.
export function createJwt(expires: Date, userId = 'user-1'): string {
  const encode = (value: object) => btoa(JSON.stringify(value));
  return `${encode({alg: 'none'})}.${encode({exp: Math.floor(expires.getTime() / 1000), UserId: userId})}.sig`;
}
