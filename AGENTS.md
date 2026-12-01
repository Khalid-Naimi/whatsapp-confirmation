# Instructions for sessions working in this repository

This is the WhatsApp confirmation service that runs on Render. Auto-deploy is OFF on Render for the web service `whatsapp-confirmation` (`srv-d6qctchj16oc73ekh900`): a push to `main` does NOT go live by itself. After merging, trigger the deploy (Render connector `trigger_deploy`, or the Render dashboard) and check `/health/ready`. The hourly cron `order-followups` reads its secret from its own `TASK_SECRET` env var (never write the secret in the start command).

## Merging and building (standing rule)

The full rule is in `AGENTS.md` of the desktop repo (`connector-wo-hd`), section "Merging and building (standing rule)". Short version:

1. Merge your own finished work into `main` yourself, after the tests pass (`npm test`). Do not ask the user to merge or push.
2. Merge in a clean checkout (a throwaway `git worktree` of `origin/main`), never by resetting or cleaning another folder that holds other sessions' work.
3. Because merged code goes live on the next deploy, keep risky features (for example stock writes) off by default and say in your report whether it was deployed.
4. Check nothing is left unmerged before you report done (`git log origin/main..<your-branch>` is empty).
5. Never commit secrets, customer data, phone numbers, or `.env` files.
