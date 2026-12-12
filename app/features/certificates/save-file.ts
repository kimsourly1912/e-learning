// Gives a File the browser got from the API to the learner as a download.

export function saveFile(file: File) {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name;
  document.body.append(link);
  link.click();
  link.remove();
  // The click starts the download at once; free the memory a moment later.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
