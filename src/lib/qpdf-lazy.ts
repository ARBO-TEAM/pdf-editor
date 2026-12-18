import type { Qpdf } from "@mssio/qpdf-wasm";

let qpdfInstancePromise: Promise<Qpdf> | null = null;

function getQpdf(): Promise<Qpdf> {
  if (!qpdfInstancePromise) {
    qpdfInstancePromise = import("@mssio/qpdf-wasm")
      .then(({ createQpdf }) => createQpdf())
      .catch((err) => {
        qpdfInstancePromise = null;
        throw err;
      });
  }
  return qpdfInstancePromise;
}

export async function encryptPdf(
  buffer: ArrayBuffer,
  opts: {
    userPassword: string;
    ownerPassword?: string;
    bits: 128 | 256;
    allow: {
      print: boolean;
      extract: boolean;
      modify: boolean;
      annotate: boolean;
    };
  },
  onProgress?: (p: number) => void,
): Promise<Uint8Array> {
  const qpdf = await getQpdf();
  const input = new Uint8Array(buffer.slice(0));
  const result = await qpdf.encrypt(input, {
    userPassword: opts.userPassword,
    ownerPassword: opts.ownerPassword || opts.userPassword,
    bits: opts.bits,
    allow: opts.allow,
    onProgress,
  });
  return result.output;
}

export async function decryptPdf(
  buffer: ArrayBuffer,
  password: string,
  onProgress?: (p: number) => void,
): Promise<Uint8Array> {
  const qpdf = await getQpdf();
  const input = new Uint8Array(buffer.slice(0));
  const result = await qpdf.decrypt(input, {
    password,
    onProgress,
  });
  return result.output;
}

export async function compressPdfWithQpdf(
  buffer: ArrayBuffer,
  level = 9,
  onProgress?: (p: number) => void,
): Promise<Uint8Array> {
  const qpdf = await getQpdf();
  const input = new Uint8Array(buffer.slice(0));
  const result = await qpdf.compress(input, {
    level,
    onProgress,
  });
  return result.output;
}
