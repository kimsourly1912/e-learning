---
format: lesson/v1
title: "Keep some rows with WHERE"
minutes: 7
---

## Filter rows

`WHERE` keeps the rows that match a condition.

```sql
SELECT id, name
FROM users
WHERE active = 1;
```
