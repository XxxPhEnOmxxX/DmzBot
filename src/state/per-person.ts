// Whether this page's server keeps conversations, memory and bots per person: the server mode. The people, the owners
// and the private conversations a team's Cloud shows come on with it; sharing does not.
import { useIdentity } from "@/identity/use-identity";

export const usePerPerson = (): boolean => useIdentity().status === "server";
