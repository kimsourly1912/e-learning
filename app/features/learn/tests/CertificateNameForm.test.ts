import { mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { ORPCError } from "@orpc/client";
import { describe, expect, it, vi } from "vitest";
import CertificateNameForm from "~/features/learn/components/CertificateNameForm.vue";

const rpc = vi.hoisted(() => ({ profile: { get: vi.fn(), update: vi.fn() } }));
vi.mock("~/utils/rpc", async (importOriginal) => ({ ...(await importOriginal<typeof import("~/utils/rpc")>()), useRpc: () => rpc }));

describe("CertificateNameForm", () => {
  it("when the server says the name is locked, explains it and tells the page", async () => {
    rpc.profile.get.mockResolvedValue({ version: 3 });
    rpc.profile.update.mockRejectedValue(new ORPCError("CERTIFICATE_NAME_LOCKED", { status: 409 }));
    const wrapper = await mountSuspended(CertificateNameForm, { props: { current: "Sok Dra" } });
    await flushPromises();
    await wrapper.get("[data-testid=certificate-name]").setValue("Sok Dara");
    await wrapper.get("form").trigger("submit");
    await flushPromises();
    expect(rpc.profile.update).toHaveBeenCalledWith({ expectedVersion: 3, certificateName: "Sok Dara" });
    expect(wrapper.get("[role=alert]").text()).toContain("Ask the course's author to fix a typo");
    expect(wrapper.emitted("locked")).toHaveLength(1);
    expect(wrapper.emitted("saved")).toBeUndefined();
  });
});
