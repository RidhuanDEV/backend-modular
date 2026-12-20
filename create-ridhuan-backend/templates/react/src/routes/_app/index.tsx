import { createFileRoute } from "@tanstack/react-router";
import { AccountPage } from "@/features/session/account-page";

export const Route = createFileRoute("/_app/")({ component: AccountPage });
