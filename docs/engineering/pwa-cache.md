# PWA cache boundaries

The service worker handles root application navigation and static public
assets only. An offline navigation to the application root can use the
cached shell. Matrix, API, signaling, authenticated requests, and
query-bearing asset paths go directly to the network. A failed asset
request cannot return the HTML shell. Worker activation removes old
ChitoTalk shell versions while preserving other origin caches.

The service worker tests cover route exclusion, authorization headers,
cache cleanup, public assets, and offline navigation. The production web
build was also checked for the standalone manifest, 192 × 192 and
512 × 512 icons, and the bundled worker. These checks do not confirm
Chrome installation or Matrix message delivery on a physical device.

A browser smoke test should install the current PWA over HTTPS, restart
it, open an encrypted room, confirm its messages are decrypted locally,
and check that Cache Storage contains only public files. Repeat after a
worker update and after closing and reopening the application offline.
