# Bots

A bot (Labs) is a named assistant with its own chat and memory. You tell it who it is and what it does, pick a project and a model, and it keeps one chat thread you can open any time. Triggers wake it on a schedule, and each wake arrives in that same chat, so the bot sees what it did before.

Use a **scheduled task** for a single prompt on a timer; use a **bot** when you want the same assistant to come back to the work with its own instructions and notes; use a **workflow** for multi-stage pipelines.

## Enable bots

Turn on **Settings → Labs → Bots** on the server that will run them (or set `"botsEnabled": true` in `~/.t3/userdata/settings.json` on headless servers). While it is off, bots and their triggers do not wake. On mobile, the toggle is under Labs and bots appear in **Settings → Bots**.

## Create a bot

Open **Open bots** from the command palette and choose **New bot**. Give it a name and describe who it is and what it does in plain words. **Open chat** starts its thread: on the first open the bot introduces itself and asks what you want it to do.

## Wake it on a schedule

On the bot's page, **New trigger** adds a schedule (at a time, once, or every interval) with a message telling the bot what to do. The run lands in the bot's chat. Triggers use the bot's project, model, and permissions, and they are managed on the bot's page rather than under Scheduled tasks.

## Notes

Notes are the bot's memory. The bot keeps them current itself with T3 Code's tools, and every wake includes them. You can read and edit them on the bot's page; your edits only replace the notes when you change that field.

## Pause and delete

**Pause** stops triggers from waking the bot until you resume it. **Delete** removes the bot and its triggers; its chat thread stays in the sidebar.
