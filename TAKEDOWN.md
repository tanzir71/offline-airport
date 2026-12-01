# Takedown and Wi-Fi policy

## Ask for something to be removed
Venues, rights holders and anyone named in the data can ask.

1. Open a [takedown issue](../../issues/new?template=takedown.yml). Issues are public, so do not put a password, a phone number or a document in it.
2. To stay out of public view, use **Security, Report a vulnerability** in this repository. Only the maintainers see it.

**We answer and act within 72 hours.** If the request is plausible, the entry is hidden first and discussed after. A Wi-Fi password is removed on request from the venue, with no reason needed.

What removal means here:
- The published packs are rebuilt without it, and installed copies drop it the next time they go online.
- Passwords live in a file of their own, `data/secrets/<IATA>.wifi.json`, so removing one touches nothing else.
- Git keeps history. If the content is sensitive, we rewrite the history and ask GitHub to clear its caches. Forks and copies on other people's devices are outside our reach, and we will say so.

## What we publish about Wi-Fi
Publish the way in, not the secret.

| Network | What the dataset stores | How the app shows it |
|---|---|---|
| Open, captive portal, SMS or kiosk login | Exact network name, method, fallback, kiosk location, how long a login lasts | Freely |
| Passpoint, OpenRoaming, eduroam | Network name and who can use it | Freely, as the safest choice |
| Password posted publicly by the venue (a sign, an official page) | The value, marked `public_posted`, with evidence. It goes stale after 30 days. | With its age and where it is posted. Greyed out once stale. |
| For customers only (a lounge desk card, a café receipt) | The method: "ask at lounge reception" | Method only |
| Per person or per session (SMS codes, kiosk printouts, ticket or seat logins) | Never a value. Rules only, such as "5 hours, 3 prints per ID". | Rules only |
| Staff, enterprise, airline operations, tills, devices, personal hotspots | Nothing. The checks reject it. | Nothing |

- Nobody is rewarded for sending a password.
- A network that only travellers reported is never shown as official.
- Text, usernames and passwords from Reddit, FlyerTalk and similar sites are never copied. They are leads, and someone has to confirm the fact somewhere else.

## Personal data
Reports are dated to the month and signed with a key that belongs to a device, not to a person. Photos stay on the device. If something about you got in anyway, ask, and it goes.
