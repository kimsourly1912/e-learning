import { guardArea } from "~/features/auth";

// Every /admin page: only an account that can open the area gets in (decision 0094).
export default defineNuxtRouteMiddleware((to, from) => guardArea({ area: "admin", to, from }));
