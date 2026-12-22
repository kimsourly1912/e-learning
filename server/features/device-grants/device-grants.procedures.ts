import { os } from "#server/orpc/base";
import type { RpcContext } from "#server/orpc/context";
import { approveDeviceGrant, denyDeviceGrant, lookupDeviceGrant } from "./device-grants.service";
import type { DeviceGrantContext } from "./device-grants.service";

// The Allow page's calls (M26). The policy (author) is applied by the RPC handler first.

function grantContext(context: RpcContext): DeviceGrantContext {
  return { db: context.db, actor: context.actor, now: Date.now() };
}

export const deviceGrantProcedures = {
  lookup: os.deviceGrant.lookup.handler(async ({ context, input }) => lookupDeviceGrant({ ...grantContext(context), input })),
  approve: os.deviceGrant.approve.handler(async ({ context, input }) => approveDeviceGrant({ ...grantContext(context), input })),
  deny: os.deviceGrant.deny.handler(async ({ context, input }) => denyDeviceGrant({ ...grantContext(context), input })),
};
