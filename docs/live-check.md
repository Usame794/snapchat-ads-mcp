# Live check on a real Snapchat account

Most of this server is tested with a mocked Snapchat API (never a real account). These features were built from Snap's reference and have **not** been run on a live account yet: bid strategies (max bid, target cost, auto-bid), lead and app ads, radius targeting around a point. This check runs each once, on a real account, and everything it creates stays **paused** and has the prefix `ZZ-LIVECHECK`. It spends nothing.

## How to run it

1. Use a Snapchat ad account you can safely test on (a small or empty one is best), with "Allow changes" on.
2. Open a new chat with the connector and paste the prompt below.
3. Read each preview. Say yes to each creation. Nothing is enabled.
4. Send the PASS/FAIL list to the maintainer. Anything that fails is fixed in the next release.
5. Afterwards delete the `ZZ-LIVECHECK` items in Ads Manager, or ask: "Delete the ZZ-LIVECHECK items" (you type each exact name to confirm).

## The prompt

```
Run a live check of my Snapchat ads connector. Use my ad account (call snap_start_here first and pick it by name if I have several).

Rules: create everything PAUSED, name every item starting with "ZZ-LIVECHECK", show me each preview and wait for my yes before each step, and never enable or delete anything. If a step fails, do not retry it more than once; copy the exact error and go on to the next step. Do not invent IDs or numbers.

Steps, one after another:
1. Create a campaign "ZZ-LIVECHECK campaign" with a sales or traffic objective.
2. Under it create ad squad "ZZ-LIVECHECK max-bid" with a daily budget at Snapchat's minimum, one country, and a MAX bid strategy.
3. Create ad squad "ZZ-LIVECHECK target-cost" with TARGET_COST (only if the goal allows it).
4. Create ad squad "ZZ-LIVECHECK auto-bid" with auto-bid (no bid).
5. Switch "ZZ-LIVECHECK max-bid" to auto-bid with snap_set_bid_strategy, then back to max bid, then undo the last change.
6. Create ad squad "ZZ-LIVECHECK radius" targeting a 5 km radius around any city centre I give you.
7. If I have a lead form, create a paused lead ad squad "ZZ-LIVECHECK lead" and a lead ad with it. If I have an app, do the same for an app install squad "ZZ-LIVECHECK app". Skip a step I cannot do and say why.
8. Look at everything you created with snap_find "ZZ-LIVECHECK" and confirm every item is PAUSED.

At the end give me a table: step, PASS or FAIL, and for FAIL the exact error message. Then tell me what to delete.
```

## What a result means

- **PASS:** Snapchat accepted it and the item shows up paused with the right settings.
- **FAIL with a Snapchat error message:** copy it exactly; it tells which field Snapchat disliked.
- **Skipped:** you had no lead form or app to use; that part stays untested.
