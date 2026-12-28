import type { AdminStatsView } from "#shared/contracts/admin";
import { rpcErrorCode, useRpc } from "~/utils/rpc";

// The site's counts, shared by the admin menu, its small-screen button and the Overview page. The admin layout asks when it
// mounts and when the page changes, so a decision shows in the menu on the next page. The server decides who is an
// admin: anyone else gets no numbers.

interface AdminOverviewState {
  /** The newest answer. It stays while the next one is on its way, and after a failure. */
  stats: AdminStatsView | null;
  /** The error code of the newest call, or null when it answered. */
  failure: string | null;
  /** How many calls were sent: only the newest one's answer counts. */
  asked: number;
}

const emptyState = (): AdminOverviewState => ({ stats: null, failure: null, asked: 0 });

export function useAdminOverview() {
  const state = useState<AdminOverviewState>("admin:overview", emptyState);
  const rpc = useRpc();

  async function load() {
    const request = state.value.asked + 1;
    state.value = { ...state.value, asked: request, failure: null };
    try {
      const stats = await rpc.admin.stats.overview();
      if (state.value.asked === request) state.value = { ...state.value, stats };
    } catch (error) {
      if (state.value.asked !== request) return;
      const failure = rpcErrorCode(error);
      // A refused account keeps no numbers, not even ones an admin's session left in this tab.
      const refused = failure === "FORBIDDEN" || failure === "UNAUTHENTICATED";
      state.value = { ...state.value, failure, stats: refused ? null : state.value.stats };
    }
  }

  /** Forgets the numbers, and whatever is still on its way: the next account may not be an admin. */
  function reset() {
    state.value = { ...emptyState(), asked: state.value.asked + 1 };
  }

  return {
    stats: computed(() => state.value.stats),
    failure: computed(() => state.value.failure),
    /** What waits for the admin, per page of the menu. */
    waiting: computed(() => ({
      authors: state.value.stats?.pendingApplications ?? 0,
      reports: (state.value.stats?.openCourseReports ?? 0) + (state.value.stats?.openNicknameReports ?? 0),
    })),
    load,
    reset,
  };
}
