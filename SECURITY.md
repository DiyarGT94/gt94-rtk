# Security

Please report a weakness by e-mail to ozturkd22@itu.edu.tr rather than in a public issue. I answer within a week.

Worth looking at: the closed network in [`web/js/core/link.js`](web/js/core/link.js) (AES-256-GCM, key derived from a 25-character code with HKDF, a counter against replays) and the readers of foreign files in [`web/js/core/files.js`](web/js/core/files.js). The pages carry a content security policy that allows scripts from the program itself only.
