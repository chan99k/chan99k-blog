# Triage Labels

스킬은 triage 역할 5개로 말한다. 이 파일은 그 역할을 이 저장소 트래커의 실제 라벨 문자열에 대응시킨다.

| Label in mattpocock/skills | Label in our tracker | Meaning                                  |
| -------------------------- | -------------------- | ---------------------------------------- |
| `needs-triage`             | `needs-triage`       | Maintainer needs to evaluate this issue  |
| `needs-info`               | `needs-info`         | Waiting on reporter for more information |
| `ready-for-agent`          | `ready-for-agent`    | Fully specified, ready for an AFK agent  |
| `ready-for-human`          | `ready-for-human`    | Requires human implementation            |
| `wontfix`                  | `wontfix`            | Will not be actioned                     |

스킬이 역할(예: "AFK-ready triage label")을 말하면 위 표의 라벨 문자열을 쓴다. Jira 에서는 이슈의 labels 필드에 적용한다.
