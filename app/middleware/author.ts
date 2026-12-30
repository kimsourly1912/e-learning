import { guardArea } from "~/features/auth";

// Every /author page: only an account that can open the area gets in (decision 0091).
export default defineNuxtRouteMiddleware((to, from) => guardArea({ area: "author", to, from }));
