// Prints the local demo's env: a random JWT secret plus anon and service-role JWTs signed with it.
// Nothing here is a real credential; it only works against the throwaway local stack.
//   node demo/keys.mjs > demo/.env
import { createHmac, randomBytes } from "node:crypto";

const secret = process.env.DEMO_JWT_SECRET ?? randomBytes(32).toString("hex");
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
function jwt(role) {
  const head = b64({ alg: "HS256", typ: "JWT" });
  const body = b64({ iss: "lectern-demo", role, iat: 1700000000, exp: 4102444800 });
  const sig = createHmac("sha256", secret).update(`${head}.${body}`).digest("base64url");
  return `${head}.${body}.${sig}`;
}
console.log(`JWT_SECRET=${secret}`);
console.log(`ANON_KEY=${jwt("anon")}`);
console.log(`SERVICE_KEY=${jwt("service_role")}`);
