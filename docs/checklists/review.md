# Review checklist

Run it on your own diff before the pull request, and on someone else's before approving. Each line is a mistake a
review has already found more than once, or once badly; the milestone says when. Skip lines your diff can't touch.

## Edits and saves

- [ ] A 409 keeps what was typed (M4, M17, M23). [Reliability](../standards/reliability.md#the-person-in-front-of-the-screen)
- [ ] Typing while a save is on its way survives it (M17). [UI states](../design/ui-standard.md#ui-states)
- [ ] The form takes a new version only from its own change (M23). [UI states](../design/ui-standard.md#ui-states)
- [ ] A double press and a second tab change nothing twice (M23). [Reliability](../standards/reliability.md#the-person-in-front-of-the-screen)

## Partial failure

- [ ] I can say what is left behind if each step fails: the batch, R2, the email (M11, M13). [Reliability](../standards/reliability.md#outside-the-database)
- [ ] A job or a cleanup is safe to run twice and finishes on the next run (M13). [Reliability](../standards/reliability.md#outside-the-database)

## Limits

- [ ] Every input has a maximum (M4, M19). [API](../standards/api.md#contracts)
- [ ] Anything repeatable has a rate limit or a constraint (M9, M19). [Security](../standards/security.md#limits)
- [ ] Parsing and unpacking are capped before they start, and the worst file was measured (M18, M19). [Data and scale](../standards/data-and-scale.md#sizes)

## Leaks at the edges

- [ ] Sign-in, sign-up and error answers say nothing about who has an account or what role (M3). [Security](../standards/security.md#what-leaves-the-server)
- [ ] A cached or server-rendered page holds only the visitor's view (M6). [Security](../standards/security.md#pages-and-caching)
- [ ] Ads, third-party scripts and their CSP stay off personal pages (M14). [Security](../standards/security.md#pages-and-caching)

## Migrations

- [ ] The migration works with the code still live, and the deploy can be undone (M20, M22). [Reliability](../standards/reliability.md#deploys)

## Decisions

- [ ] Every "decided" rule quotes the owner's words and date, or says "agent pick, owner to confirm" (M6, M21). [Feature standard](../feature-standard.md#template)

## UI states

- [ ] Loading, empty, error with retry, and partly loaded each have their own screen (M12, M13). [UI states](../design/ui-standard.md#ui-states)
- [ ] Menus, dialogs and focus behave when opened, closed and opened again (M24). [UI states](../design/ui-standard.md#ui-states)
- [ ] Messages stay true if the network drops; errors have `role="alert"` (M13). [Wording](../design/ui-standard.md#wording)
