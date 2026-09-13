/**
 * One PUT to a signed URL, with progress.
 *
 * XMLHttpRequest rather than fetch, purely because it reports upload progress and fetch
 * still does not. The headers must be exactly the ones the signature covers; changing
 * or dropping one makes Cloud Storage reject the request, which is the point.
 *
 * Shared by every surface that uploads an image, so a trade's screenshot and a setup's
 * example reach the bucket by identical means.
 */
export function putSigned(
  url: string,
  headers: Record<string, string>,
  file: File,
  onProgress: (fraction: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("PUT", url, true);
    for (const [name, value] of Object.entries(headers)) request.setRequestHeader(name, value);

    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(event.loaded / event.total);
    };
    request.onload = () =>
      request.status >= 200 && request.status < 300
        ? resolve()
        : reject(new Error(`Upload failed with status ${request.status}`));
    request.onerror = () => reject(new Error("Network error during upload"));
    request.onabort = () => reject(new Error("Upload aborted"));

    request.send(file);
  });
}
