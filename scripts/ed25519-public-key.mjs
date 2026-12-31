// Prints the public key, in base64, of a file that holds a base64 Ed25519 seed.
import { createPrivateKey, createPublicKey } from "node:crypto";
import { readFileSync } from "node:fs";

const seed = Buffer.from(readFileSync(process.argv[2], "utf8").trim(), "base64");
if (seed.length !== 32) throw new Error(`Expected a 32-byte seed, got ${seed.length} bytes`);
const pkcs8 = Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), seed]);
const key = createPublicKey(createPrivateKey({ key: pkcs8, format: "der", type: "pkcs8" }));
console.log(key.export({ format: "der", type: "spki" }).subarray(-32).toString("base64"));
