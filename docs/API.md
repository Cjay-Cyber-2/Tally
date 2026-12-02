# Tally API contract

All routes are under `/api`, JSON in and out, authenticated by the httpOnly
`tally_session` cookie (send `credentials: 'same-origin'`). Errors are always
`{ "error": "<CODE>", "message": "<plain-language text>" }` — show `message`
to users; branch on `error`.

Students must also present their device token: the server sets the httpOnly
`tally_device` cookie, and the client should mirror the token returned from
login in `localStorage['tally.deviceToken']` and send it as the
`X-Device-Token` header on student requests and as `deviceToken` in the login
body.

## Auth
| Method | Path | Body | Response |
|---|---|---|---|
| POST | /auth/register | `{ username, email, password, role:'student', matricNumber, fullName, department? }` | `201 { user }` |
| POST | /auth/login | `{ email, password, deviceToken? }` | `{ user, deviceToken? }` (deviceToken only on first bind) · 401 `UNAUTHENTICATED` / `DEVICE_NOT_BOUND` |
| POST | /auth/logout | — | `{ ok }` |
| GET | /auth/me | — | `{ user }` |

`user = { userId, username, email, role: 'student'|'lecturer'|'admin', studentId?, matricNumber?, fullName?, department? }`

Lecturer/admin accounts are created by an admin through `/auth/register` with `role`.

## Courses (lecturer/admin)
| GET | /courses | | `{ courses:[{ courseId, courseCode, courseTitle, lecturerId, lecturerUsername, enrolledCount, openSessionId }] }` |
| POST | /courses | `{ courseCode, courseTitle, lecturerId? (admin) }` | `201 { course }` |
| GET | /courses/:id/students | | `{ students:[{ studentId, matricNumber, fullName, department }] }` |
| POST | /courses/:id/enrol | `{ studentIds?:[], matricNumbers?:[] }` | `{ enrolled:[ids], added }` |
| DELETE | /courses/:id/enrol/:studentId | | `{ ok }` |

## Sessions (lecturer/admin)
| GET | /sessions?courseId=&open=true\|false | | `{ sessions:[session + recordCount] }` |
| POST | /sessions | `{ courseId, latitude, longitude, radiusM?, maxAccuracyM?, scanMode:'direct'\|'relay', relayConfig?:{ maxDepth, maxFanout, peerDistanceM, relayRadiusM, grantTtlS, issuerMoveLimitM } }` | `201 { session }` · 409 `CONFLICT` (has `sessionId` of the open one) · 400 `INVALID_VENUE` |
| GET | /sessions/:id | | `{ session }` |
| GET | /sessions/:id/token | | `{ qrPayload, qrDataUrl, expiresAt, nextRotationAt, rotationSeconds }` — poll every ~2 s; render `qrDataUrl` as an `<img>` |
| GET | /sessions/:id/roster | | `{ session, enrolledCount, presentCount, records:[{ recordId, studentId, matricNumber, fullName, scanTime, status, hopDepth, relayParentId, markedByUsername, manualReason, anomalies:[{type,detail}] }] }` |
| GET | /sessions/:id/tree | | `{ sessionId, scanMode, total, maxDepth, roots:[node] }`, `node = { recordId, studentId, matricNumber, fullName, hopDepth, status, scanTime, separationM, children:[node] }` |
| GET | /sessions/:id/anomalies | | `{ clusterEvaluation:{ status:'applied'\|'skipped'\|'session_flagged', submissionCount, centroidOffsetM, detail, sessionFlagged } \| null, anomalies:[{ anomalyId, studentId, matricNumber, fullName, type, detail, flaggedAt }] }` |
| POST | /sessions/:id/close | | `{ session, totalRecords, cluster:{ status, detail, flagged } }` |
| POST | /sessions/:id/manual | `{ studentId, reason }` | `201 { record }` |

`session = { sessionId, courseId, courseCode, courseTitle, startedAt, closedAt, open, latitude, longitude, radiusM, maxAccuracyM, scanMode, relayConfig|null }`

## Attendance (student)
| POST | /attendance/scan | `{ token, latitude, longitude, accuracy, positionTime (ms epoch), secondReading:{ latitude, longitude, accuracy } }` | `{ record:{ recordId, sessionId, status, hopDepth }, scanMode }` |
| GET | /attendance/mine | | `{ records:[{ recordId, sessionId, scanTime, status, hopDepth, courseCode, courseTitle, scanMode }] }` |

`token` is the raw string read from the QR code (format `TALLY1:<64 hex>`).
The client takes two position readings `CLUSTER_RESAMPLE_GAP_MS` (3000 ms)
apart; the first is the main reading, the second is `secondReading`.

## Relay (student)
| POST | /relay/grant | `{ sessionId, latitude, longitude, accuracy }` | `{ relayPayload, expiresAt, ttlSeconds, usesRemaining, hopDepth }` — render `relayPayload` as a QR on the student's phone |
| GET | /relay/status?sessionId= | | `{ scanMode, open, grantsIssued, grantsRemaining }` |

## Device binding (lecturer/admin)
| GET | /admin/students?q= | | `{ students:[{ studentId, matricNumber, fullName, email, bound, boundAt, releasesThisSemester, releaseLimit, releaseWarning }] }` |
| POST | /admin/students/:id/release | `{ reason, confirm? }` | `{ student }` · 409 `RELEASE_CONFIRMATION_REQUIRED` (repeat with `confirm:true` after the user confirms) |
| GET | /admin/students/:id/binding-log | | `{ log:[{ action, authorisedByUsername, reason, performedAt }] }` |

## Reports (lecturer/admin)
| GET | /reports/sessions/:id?status=&format=csv | | `{ session, totals:{ total, present, late, manual, enrolled, flaggedStudents }, records:[...] }` or CSV download |
| GET | /reports/courses/:id?from=&to=&format=csv | | `{ course, sessions:[...], students:[{ matricNumber, fullName, attended, totalSessions, percentage, manual, anomalies }] }` or CSV |
