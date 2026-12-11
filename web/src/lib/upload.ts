export type UploadResult = { ok: true; blob: Blob; name: string } | { ok: false; code: string };

export function fileNameFrom(cd: string | null, fallback: string): string {
  if (!cd) return fallback;
  const star = /filename\*=UTF-8''([^;]+)/i.exec(cd);
  if (star) return decodeURIComponent(star[1]);
  const plain = /filename="?([^";]+)"?/i.exec(cd);
  return plain ? plain[1] : fallback;
}

/** POST a form to the tool proxy with upload progress (0–100). */
export function postTool(toolId: string, form: FormData, onProgress: (pct: number) => void, fallbackName: string): Promise<UploadResult> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `/api/tools/${toolId}`);
    xhr.responseType = "blob";
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100)); };
    xhr.upload.onload = () => onProgress(100);
    xhr.onerror = () => resolve({ ok: false, code: "network" });
    xhr.onload = async () => {
      if (xhr.status === 200) {
        resolve({ ok: true, blob: xhr.response, name: fileNameFrom(xhr.getResponseHeader("content-disposition"), fallbackName) });
        return;
      }
      try {
        const body = JSON.parse(await (xhr.response as Blob).text());
        resolve({ ok: false, code: typeof body.error === "string" ? body.error : "upstream" });
      } catch {
        resolve({ ok: false, code: xhr.status === 413 ? "too_large" : "upstream" });
      }
    };
    xhr.send(form);
  });
}

/** Re-encode an image as JPEG in the browser, optionally scaled. */
export async function imageToJpeg(file: File, scale = 1, quality = 0.9): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bmp.width * scale));
  canvas.height = Math.max(1, Math.round(bmp.height * scale));
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff"; // JPEG has no alpha
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("encode"))), "image/jpeg", quality));
}
