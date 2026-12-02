# ChitoTalk — Master Design System

This design system documents the implemented React/Tauri interface. It adapts the UI/UX Pro Max web/desktop guidance for accessibility, responsive layout, interaction feedback, semantic color, and reduced motion to a Persian-first, right-to-left group messenger.

## Product and interaction model

- **Product type:** self-hosted social/group messaging with live voice.
- **Primary users:** small private groups on desktop and modern browsers.
- **Direction:** RTL for the application shell, chat, forms, and member lists. Technical identifiers, usernames, and device IDs use LTR where needed.
- **Group model:** one private Matrix room represents one ChitoTalk group.
- **Text channel:** each group exposes a default `گفت‌وگو` channel.
- **Voice channel:** each group maps to one LiveKit room derived from its Matrix room ID. The first member to connect causes the media room to be created.
- **Navigation invariant:** changing the selected chat group does not disconnect an already active voice room. The voice panel always identifies the group currently carrying the call.
- **Permission invariant:** joining a voice room requests microphone permission once, then stops the temporary capture so the call starts muted. Turning the microphone on later never needs a second prompt when permission was granted; a denial keeps the user in the room as a listener.

## Visual direction

A Discord-inspired dark workspace, not a pixel-for-pixel copy: dense but readable navigation, quiet surfaces, a strong central chat area, clear voice state, and restrained accent color. No glassmorphism, decorative gradients on routine surfaces, placeholder cards, fake group content, or structural emoji icons.

## Color tokens

| Token | Value | Use |
|---|---|---|
| `--app-bg` | `#1e1f22` | app canvas and server rail |
| `--sidebar-bg` | `#2b2d31` | group/channel and voice panels |
| `--chat-bg` | `#313338` | primary chat surface |
| `--panel-raised` | `#383a40` | composer and controls |
| `--panel-hover` | `#35373c` | hover surfaces |
| `--panel-active` | `#404249` | selected channel |
| `--border` | `#41434a` | structural dividers |
| `--text-primary` | `#f2f3f5` | headings and primary content |
| `--text-secondary` | `#c4c8ce` | body text |
| `--text-muted` | `#b5bac1` | supporting text |
| `--text-faint` | `#949ba4` | secondary labels and metadata |
| `--accent` | `#5865f2` | primary actions and selected state |
| `--success` | `#23a55a` | connected/online state |
| `--danger` | `#da373c` | destructive/disconnected state |
| `--warning` | `#f0b232` | connecting/attention state |

Normal text pairs are designed to meet WCAG AA contrast (4.5:1); muted text remains legible on both the chat and sidebar surfaces. Functional states always include a label or icon in addition to color.

## Typography

- System-first stack: Inter, Vazirmatn when installed, Segoe UI, Tahoma, sans-serif.
- Persian body copy: 12–14 px on desktop, 16 px minimum for editable text on narrow mobile screens.
- Scale: 9/10 px metadata, 11/12 px labels, 13/14 px body, 15/17 px section titles, 21/27 px page headings.
- Body line-height: 1.6–1.8 for Persian readability.
- Message bodies preserve line breaks and wrap long tokens without horizontal overflow.

## Spacing, shape, and elevation

- Spacing rhythm: 4, 8, 12, 16, 24, 32 px.
- Radius: 6 px small controls, 8–10 px standard controls, 14–16 px large surfaces.
- Elevation: flat panels separated by surface tone and one-pixel dividers; reserve shadow for drawers and modal surfaces.
- Icon family: Lucide React, consistent 1.8–2 px stroke; 16–20 px control icons and 23–26 px brand/hero icons.

## Layout

- Desktop: 72 px group rail, 250 px channel sidebar, flexible chat, 304 px voice/member panel.
- Compact desktop: 64 px group rail, 224 px channel sidebar, flexible chat, 282 px voice panel.
- Tablet/mobile: persistent 56–62 px group rail, channel sidebar as a drawer, voice panel as a bottom sheet, and chat as the primary content.
- Main chat and voice panel have independent scroll regions; the composer remains anchored below the message list.
- Breakpoints: 1180 px (compact desktop), 980 px (drawer layout), 600 px (small mobile).

## Motion and feedback

- Fast control feedback: 130 ms.
- Standard surface/state transitions: 190 ms.
- Drawers and larger spatial transitions: 250 ms.
- Easing: `cubic-bezier(.2, 0, 0, 1)` for entering/resting states.
- Animate opacity and transforms; do not animate width/height/top/left for routine navigation.
- Every interactive control has hover/focus/pressed/disabled states. Loading actions disable duplicate submissions and show a local progress indicator.
- Modals, drawers, selection, and message entry transition without changing surrounding layout bounds.
- `prefers-reduced-motion: reduce` disables non-essential animation and smooth scrolling.

## Accessibility

- Keyboard-operable buttons, forms, tabs, modal actions, and message composer.
- Visible 2 px focus ring on interactive controls.
- Icon-only buttons have an accessible name and a tooltip/title.
- Form fields have visible labels, inline validation, and linked error messaging.
- Color is never the only signal for voice, connection, presence, or error state.
- Message list uses a polite live region; status changes do not move focus.
- Minimum 36–44 px visual control height for desktop; touch layouts use larger 42–48 px controls where practical.
- No hover-only actions; responsive drawers have explicit buttons and close controls.

## Release acceptance checks

- Create a group and verify that its chat becomes active without a second navigation step.
- Invite an existing account; verify the invite appears and can be accepted or rejected.
- Send and receive plain-text messages; load earlier history without jumping to the newest message.
- Create/join the group's voice room; verify chat navigation does not disconnect the active call.
- Verify mute, deafen, leave, reconnect status, microphone permission denial, and device removal.
- Verify microphone and speaker selection on Windows and Linux; if the WebView does not support output selection, keep the system default and show the limitation.
- Verify desktop widths, 980 px drawer behavior, 600 px mobile layout, keyboard focus, and reduced-motion behavior.
- Run frontend tests, backend authorization tests, web build, Windows installer build, and Linux AppImage/DEB build.
