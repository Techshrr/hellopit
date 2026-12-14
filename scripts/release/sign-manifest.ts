import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  serializeManifestForSigning,
  type SignedUpdateManifest,
  type UnsignedUpdateManifest,
} from "../../src/modules/updater";

function readFlag(args: string[], flag: string): string | null {
  const inline = args.find((a) => a.startsWith(`--${flag}=`));
  if (inline) return inline.slice(flag.length + 3).trim();
  const idx = args.indexOf(`--${flag}`);
  if (idx !== -1 && idx + 1 < args.length) return args[idx + 1]!.trim();
  return null;
}

function main() {
  const args = process.argv.slice(2);
  if (args.includes("--keygen")) {
    const outDir = path.resolve(readFlag(args, "out-dir") ?? ".release-keys");
    fs.mkdirSync(outDir, { recursive: true });
    const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519", {
      publicKeyEncoding: { type: "spki", format: "pem" },
      privateKeyEncoding: { type: "pkcs8", format: "pem" },
    });
    fs.writeFileSync(path.join(outDir, "update-public.pem"), publicKey, "utf8");
    fs.writeFileSync(path.join(outDir, "update-private.pem"), privateKey, {
      encoding: "utf8",
      mode: 0o600,
    });
    console.log(`Generated Ed25519 keypair in ${outDir}`);
    return;
  }

  const inputPath = readFlag(args, "manifest");
  const privateKeyPath = readFlag(args, "private-key");
  const outputPath = readFlag(args, "out") ?? inputPath;
  if (!inputPath || !privateKeyPath || !outputPath) {
    console.error(
      "Usage:\n" +
        "  tsx scripts/release/sign-manifest.ts --keygen --out-dir <dir>\n" +
        "  tsx scripts/release/sign-manifest.ts --manifest <unsigned.json> --private-key <priv.pem> [--out <signed.json>]"
    );
    process.exit(1);
  }

  const raw = JSON.parse(fs.readFileSync(inputPath, "utf8")) as Record<string, unknown>;
  const { signature: _ignore, ...unsigned } = raw;
  void _ignore;
  const canonical = serializeManifestForSigning(unsigned as UnsignedUpdateManifest);
  const privPem = fs.readFileSync(privateKeyPath, "utf8");
  const sig = crypto.sign(null, Buffer.from(canonical, "utf8"), privPem).toString("base64");

  const signed: SignedUpdateManifest = {
    ...(unsigned as UnsignedUpdateManifest),
    signature: sig,
  };
  fs.writeFileSync(outputPath, `${JSON.stringify(signed, null, 2)}\n`, "utf8");
  console.log(`Signed manifest written to ${outputPath}`);
}

main();
