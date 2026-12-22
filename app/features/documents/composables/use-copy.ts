// The "copy code" button of a code block, on the lesson page and in the editor: copies the text and says so for a
// moment. Browser only, like the click that calls it.

const SHOWN_MS = 2000;

export function useCopy() {
  const copied = ref(false);
  let timer: ReturnType<typeof setTimeout> | undefined;

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      copied.value = true;
      clearTimeout(timer);
      timer = setTimeout(() => {
        copied.value = false;
      }, SHOWN_MS);
    } catch {
      // The browser refused (no permission): nothing to tell the reader; the text can still be selected.
    }
  }

  onBeforeUnmount(() => clearTimeout(timer));
  return { copied, copy };
}
