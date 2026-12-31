---
"dayline": patch
---

Fixed: Checks that were run again count once. When a pull request's checks were cancelled and run again on the same commit, the cancelled ones still counted, so it could say Checks failing after the new run passed; only the latest run of each check counts now.
