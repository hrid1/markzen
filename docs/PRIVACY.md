# Feedback data and extension disclosure

Markzen saves the text, priority, category, and time supplied when you submit feedback. Optional context includes the website origin and path, page title, browser and OS information, screen and viewport details, and the selected element's selector, dimensions, and position. URL credentials, query strings and fragments are stripped from submitted context. The capture flow excludes host form values, cookies, headers, and page markup. Review the context preview before sending because page titles and paths can still contain information about the page.

The extension activates only after you choose **Start Feedback** on an ordinary web page. The **Capture screenshot** action takes a visible-tab image while the Markzen overlay is hidden. You can preview and remove the image before submitting. Avoid capturing any visible content you do not want to share with your project. The guest widget submits feedback without screenshots.

Feedback in **This device only** stays in that Chrome profile. Linked project feedback is shared with authorized project members. Offline drafts and associated screenshots wait in the extension's local outbox until they can be sent. The popup can delete device-only records, and authorized users can remove attachments or archive tasks through the dashboard. Workspace administrators should handle wider deletion and retention requests for their deployment.

This document describes the local MVP. Review provider-specific retention, customer contacts, and privacy disclosures before public release.
