import { mountSuspended } from "@nuxt/test-utils/runtime";
import { describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import { IMAGE_UPLOADS } from "~/features/documents/editor/image-uploads";
import type { Photo, SearchPhotos } from "~/features/documents/editor/image-uploads";
import PhotoSearch from "~/features/documents/editor/views/PhotoSearch.vue";

const photo = (id: number): Photo => ({
  id,
  preview: "data:image/png;base64,AA==",
  src: `https://images.pexels.com/photos/${id}/a.jpeg`,
  pageUrl: `https://www.pexels.com/photo/${id}/`,
  photographer: "Ana Lee",
  alt: "Brown rocks",
});

async function mountSearch(searchPhotos: SearchPhotos) {
  const wrapper = await mountSuspended(PhotoSearch, {
    global: { provide: { [IMAGE_UPLOADS as symbol]: { upload: vi.fn(), searchPhotos, states: {}, openId: ref(null), fill: vi.fn() } } },
  });
  const search = async (text: string) => {
    await wrapper.get("[data-testid=photo-query]").setValue(text);
    await wrapper.get("form").trigger("submit");
  };
  const photos = () => wrapper.findAll("[data-testid=photo]");
  return { wrapper, search, photos };
}

describe("PhotoSearch", () => {
  it("adds more of what was searched for, whatever is typed since, and picks a photo with its credit", async () => {
    const searchPhotos = vi.fn<SearchPhotos>(async ({ page }) => ({ ok: true, photos: [photo(page)], nextPage: page === 1 ? 2 : null }));
    const { wrapper, search, photos } = await mountSearch(searchPhotos);
    await search("  rocks ");
    await vi.waitFor(() => expect(photos()).toHaveLength(1));
    await wrapper.get("[data-testid=photo-query]").setValue("trees");
    expect(searchPhotos).toHaveBeenCalledTimes(1);

    const more = () => wrapper.findAll("button").find((button) => button.text() === "Show more");
    await more()!.trigger("click");
    await vi.waitFor(() => expect(photos()).toHaveLength(2));
    expect(searchPhotos).toHaveBeenLastCalledWith({ query: "rocks", page: 2 });
    expect(more()).toBeUndefined();

    await photos()[1]!.trigger("click");
    expect(wrapper.emitted("pick")).toEqual([[{ url: photo(2).src, photo: { alt: "Brown rocks", title: "Photo by Ana Lee on Pexels" } }]]);
  });

  it("shows why a search failed, and says when nothing was found", async () => {
    const searchPhotos = vi.fn<SearchPhotos>()
      .mockResolvedValueOnce({ ok: false, message: "Not set up" })
      .mockResolvedValueOnce({ ok: true, photos: [], nextPage: null });
    const { wrapper, search } = await mountSearch(searchPhotos);
    const message = () => wrapper.get("[data-testid=photo-message]").text();
    await search("rocks");
    await vi.waitFor(() => expect(message()).toBe("Not set up"));
    await search("zzz");
    await vi.waitFor(() => expect(message()).toContain("No photos for \"zzz\""));
  });
});
