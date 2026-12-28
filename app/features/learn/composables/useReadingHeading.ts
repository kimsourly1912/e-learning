// The heading being read: the last one that has passed just under the sticky lesson bar. Headings are looked up by id on
// every move, because the lesson's text is drawn after the page mounts.

/** A little below where a followed link puts a heading (scroll-mt-16), in px. */
const READING_LINE = 80;

export function useReadingHeading(ids: () => string[]) {
  const current = ref<string | null>(null);
  let frame = 0;

  function update() {
    frame = 0;
    const list = ids();
    // At the end of the page the last headings can't reach the line: the last one on screen is the one being read.
    const atEnd = window.scrollY > 0 && window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
    const line = atEnd ? window.innerHeight : READING_LINE;
    const passed = list.filter((id) => {
      const heading = document.getElementById(id);
      return heading !== null && heading.getBoundingClientRect().top <= line;
    });
    current.value = passed.at(-1) ?? list[0] ?? null;
  }

  function schedule() {
    frame ||= requestAnimationFrame(update);
  }

  onMounted(() => {
    update();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule, { passive: true });
  });
  watch(ids, schedule);
  onBeforeUnmount(() => {
    window.removeEventListener("scroll", schedule);
    window.removeEventListener("resize", schedule);
    cancelAnimationFrame(frame);
  });

  return current;
}
