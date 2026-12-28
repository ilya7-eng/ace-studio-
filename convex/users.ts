import { authenticatedMutation } from "./functions";
export const deleteAccount = authenticatedMutation({
  args: {},
  handler: async () => {
    throw new Error("Account deletion is unavailable in the shared studio.");
  },
});
