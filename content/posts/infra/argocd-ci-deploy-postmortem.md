---
title: "ArgoCD Image Updater가 안 돼서 CI 배포를 만들었는데, selfHeal이 전부 되돌려서, 결국 release 브랜치 GitOps로 갈아탄 이야기"
summary: "ArgoCD Image Updater가 ArgoCD v3.3.4에서 동작하지 않아 GitHub Actions CI에서 직접 배포하려 했다. WIF + IAP 터널 + argocd CLI 방식으로 구현했으나, ArgoCD의 selfHeal: true가 argocd app set --kustomize-image override를 60초마다 되돌리는 것을 발견. 이것이 ArgoCD의 의도된 동작(파라미터 override는 dev/test 용도)임을 확인하고, 결국 release 브랜치 기반 GitOps 패턴으로 전환. 그 와중에 I..."
publishedAt: 2026-03-26
category: infra
tags: ["argocd", "gcp", "github-actions", "gitops", "postmortem"]
status: draft
project: giftify
source: "vault:01-Projects/blog/drafts/260326-GIFTIFY-01-argocd-ci-deploy-postmortem.md"
---
## TL;DR

ArgoCD Image Updater가 ArgoCD v3.3.4에서 동작하지 않아 GitHub Actions CI에서 직접 배포하려 했다. WIF + IAP 터널 + argocd CLI 방식으로 구현했으나, ArgoCD의 `selfHeal: true`가 `argocd app set --kustomize-image` override를 60초마다 되돌리는 것을 발견. 이것이 ArgoCD의 **의도된 동작**(파라미터 override는 dev/test 용도)임을 확인하고, 결국 release 브랜치 기반 GitOps 패턴으로 전환. 그 와중에 Image Updater가 아직 살아있어서 계속 이전 이미지 태그를 덮어쓰고 있었다는 것까지 발견.

---

## 1. 배경: 왜 이 삽질이 시작됐나

### 기존 구조

```
develop 브랜치 push
  → ArgoCD가 자동 싱크 (selfHeal: true, prune: true)
  → kustomize build로 manifest 생성
  → k3s에 배포

Docker 이미지 태그 변경
  → ArgoCD Image Updater가 GHCR 감시
  → 새 semver 태그 발견 시 Application의 kustomize-image override
  → 자동 배포
```

- **환경**: GCP VM 2대 (prod: `giftify-app`, staging: `giftify-staging`), 각각 k3s + ArgoCD
- **ArgoCD 버전**: v3.3.4
- **Image Updater 버전**: v1.1.1
- **배포 빈도**: 주 2-3회

### 문제 발생

ArgoCD Image Updater v1.1.1이 ArgoCD v3.3.4의 `Application.status.sourceType` 필드가 빈 값인 문제를 처리하지 못해 이미지 업데이트가 완전히 동작하지 않았다.

### 시도한 것들 (모두 실패)

1. **CR 삭제 후 재생성** — sourceType 문제 지속
2. **annotation 기반 전환** (`argocd-image-updater.argoproj.io/*`) — 동일한 오류
3. **`kustomize: {}` 제거** — 변화 없음
4. **Image Updater v0.18 다운그레이드** — ArgoCD v3과 호환 안 됨

4가지 시도가 전부 실패한 시점에서, Image Updater를 포기하고 CI에서 직접 배포하는 방식으로 전환하기로 결정.

---

## 2. 첫 번째 시도: WIF + IAP 터널 + argocd CLI

### 설계

```
GitHub Web UI에서 릴리스 생성
  → Git 태그 (v0.0.22) 푸시
  → CI: build → docker (이미지 빌드 + GHCR 푸시)
  → CI: deploy job
       1. GCP Workload Identity Federation으로 OIDC 토큰 교환
       2. 임시 GCP SA 토큰 발급
       3. gcloud ssh --tunnel-through-iap로 VM 접속
       4. argocd login → app set --kustomize-image → sync → wait
       5. staging → prod 순서
       6. Discord 알림
```

### 왜 이 방식을 선택했나

- **Option A (argocd app set --kustomize-image)**: ArgoCD가 kustomize build 전에 이미지 파라미터를 주입. selfHeal과 충돌 없음(이라고 생각했음). 즉시 배포.
- **Option B (Git commit으로 kustomization.yaml 수정)**: GitOps 원칙 유지, 하지만 CI 트리거 재귀 위험, 히스토리 오염
- **Option C (kubectl set image + selfHeal 비활성화)**: GitOps 포기

Option A를 선택한 이유: selfHeal과 충돌 없다고 판단 + WIF/IAP 터널 학습 목적

### GCP 인프라 설정 (Phase 1)

```bash
# Workload Identity Pool
gcloud iam workload-identity-pools create github-actions \
  --location=global \
  --display-name="GitHub Actions OIDC Pool" \
  --project=<PROJECT_ID>

# OIDC Provider
gcloud iam workload-identity-pools providers create-oidc github-oidc \
  --location=global \
  --workload-identity-pool=github-actions \
  --issuer-uri=https://token.actions.githubusercontent.com \
  --attribute-mapping="google.subject=assertion.sub,attribute.actor=assertion.actor,attribute.repository=assertion.repository" \
  --attribute-condition="assertion.repository == 'prgrms-be-adv-devcourse/beadv4_4_Team201_BE'" \
  --project=<PROJECT_ID>

# Service Account + IAM
gcloud iam service-accounts create gha-deploy-sa \
  --display-name="GitHub Actions Deploy SA" \
  --project=<PROJECT_ID>

SA_EMAIL="gha-deploy-sa@<PROJECT_ID>.iam.gserviceaccount.com"

# WIF 바인딩 — 여기서 프로젝트 번호를 잘못 넣어서 한번 실패
# <PROJECT_ID>은 프로젝트 ID이고, 실제 프로젝트 번호는 <PROJECT_NUMBER>
gcloud iam service-accounts add-iam-policy-binding $SA_EMAIL \
  --role="roles/iam.workloadIdentityUser" \
  --member="principalSet://iam.googleapis.com/projects/<PROJECT_NUMBER>/locations/global/workloadIdentityPools/github-actions/attribute.repository/prgrms-be-adv-devcourse/beadv4_4_Team201_BE"

# compute.instanceAdmin.v1, iap.tunnelResourceAccessor, iam.serviceAccountUser
```

**함정 1: 프로젝트 ID ≠ 프로젝트 번호**

`<PROJECT_ID>`은 프로젝트 ID이고, WIF의 `principalSet://iam.googleapis.com/projects/` 뒤에는 **프로젝트 번호** `<PROJECT_NUMBER>`가 와야 한다. `gcloud projects describe <PROJECT_ID> --format="value(projectNumber)"`로 확인 필요.

### GitHub Secrets 등록 (Phase 2)

- `WIF_PROVIDER`: `projects/<PROJECT_NUMBER>/locations/global/workloadIdentityPools/github-actions/providers/github-oidc`
- `WIF_SERVICE_ACCOUNT`: `gha-deploy-sa@<PROJECT_ID>.iam.gserviceaccount.com`
- `ARGOCD_ADMIN_PASSWORD_PROD`: VM에서 확인
- `ARGOCD_ADMIN_PASSWORD_STAGING`: VM에서 확인
- `DISCORD_WEBHOOK_URL`: 기존 grafana-secrets에서 복사

**함정 2: prod/staging ArgoCD 비밀번호가 다름**

처음에 `ARGOCD_ADMIN_PASSWORD` 하나로 설정했다가, prod에서 "Invalid username or password" 오류. `argocd-initial-admin-secret`은 초기 비밀번호이고, prod에서 이전에 비밀번호를 변경한 적이 있었다. 비밀번호 리셋 후 Secret을 `_PROD`, `_STAGING`으로 분리.

### CI Workflow 구현 (Phase 3)

PR 5개를 머지하면서 점진적으로 수정:

**PR #455**: 최초 deploy job 추가 (argocd CLI 직접 실행)
- 문제: VM 호스트에 argocd CLI가 설치되어 있지 않았음

**PR #456**: `kubectl exec`으로 argocd-server pod 내부에서 실행하도록 변경
- 문제: argocd-server가 ClusterIP 타입이라 VM 호스트에서 localhost:8080 접근 불가
- 해결: `kubectl exec -n argocd $POD -- argocd ...`

**PR #457**: `&&` 체이닝 추가 + prod kustomize 경로 수정
- 문제 1: 명령어가 줄바꿈으로 나열되어 `app set` 실패해도 `sync`가 실행됨
- 문제 2: prod overlay에서 `../../base/apps/grafana/dashboards/token-blacklist-security.json` 참조 → kustomize 보안 제약으로 빌드 실패
- 해결: 파일을 overlay 내부로 복사

**PR #458**: sync retry를 shell for 루프로 변경
- 문제: `set -e` + `&&` 환경에서 `--retry-limit 3`이 작동하지 않음 (exit code 20으로 즉시 중단)
- 해결: `for i in 1 2 3; do ... && break; sleep 10; done`

**PR #459**: overlay에서 api-server images 항목 제거
- 문제: selfHeal이 kustomize-image override를 되돌림

---

## 3. selfHeal의 반격: 60초마다 되돌아오는 이미지 태그

### 발견 과정

수동 테스트에서 `argocd app set --kustomize-image :0.0.22` 실행 직후 확인하면 `0.0.22`가 설정되어 있음. 하지만 60초 후 다시 확인하면 `1322857`(이전 Image Updater가 설정한 값)로 되돌아감.

```
=== AFTER SET ===
{"images": ["ghcr.io/.../api-server:0.0.22"]}
=== WAITING 30s for selfHeal ===
=== AFTER 30s ===
{"images": ["ghcr.io/.../api-server:0.0.22"]}  # 아직 유지

... 60초 후 ...

{"images": ["ghcr.io/.../api-server:1322857"]}  # 되돌아감!
```

### 원인 조사

**가설 1: overlay의 `images` 섹션과 충돌** → 제거해도 동일
**가설 2: ArgoCD 캐시 문제** → repo-server + redis 재시작해도 동일
**가설 3: Application controller 내부 상태** → 전체 재시작해도 동일
**가설 4: Application 삭제 후 재생성** → 재생성해도 `1322857`이 다시 나타남

### Deep Research 결과

ArgoCD 공식 문서 및 GitHub Issues 조사:

- **`argocd app set --kustomize-image`는 "임시(ephemeral) override"**
- ArgoCD 공식 문서: "Parameter overrides feature is provided mainly as a convenience to developers and is intended to be used in **dev/test environments, vs. production environments**."
- `selfHeal: true`는 Git 저장소를 Single Source of Truth로 취급하여 주기적으로 동기화
- Git에 이미지 태그가 없으면 selfHeal이 override를 "drift"로 판단하고 제거

**참고 자료:**
- [ArgoCD Parameter Overrides 문서](https://argo-cd.readthedocs.io/en/stable/user-guide/parameters/)
- [ArgoCD Automated Sync Policy 문서](https://argo-cd.readthedocs.io/en/stable/user-guide/auto_sync/)
- [GitHub Issue #9101: ApplicationSets overwrite manual parameter overrides](https://github.com/argoproj/argo-cd/issues/9101)

### 결론

**Option A(`argocd app set --kustomize-image`)는 `selfHeal: true` 환경에서 프로덕션 배포에 사용할 수 없다.** 이건 ArgoCD의 버그가 아니라 의도된 설계.

---

## 4. 진짜 범인: Image Updater가 아직 살아있었다

Application 삭제 후 재생성, ArgoCD 전체 재시작, Redis 캐시 초기화를 전부 해도 `1322857`이 돌아오길래 미치는 줄 알았는데, 결국 확인해보니:

```bash
$ kubectl get pod -n argocd -l app.kubernetes.io/name=argocd-image-updater
NAME                                               READY   STATUS    RESTARTS
argocd-image-updater-controller-65747ddcc9-96xjm   1/1     Running   1 (18h ago)
```

**Image Updater가 아직 Running이었다.**

`infra/k3s/argocd/kustomization.yaml`에 `replicas: 0` 패치를 추가했지만, 이 파일은 ArgoCD 자체 설정이라 `giftify` Application의 관리 범위(`infra/k3s/overlays/prod`)에 포함되지 않았다. ArgoCD kustomization은 초기 설치 시 수동으로 `kubectl apply -k`로 적용하는 것이지, giftify Application이 자동 싱크하는 대상이 아니었다.

Image Updater는 `write-back-method: argocd` 설정으로 Application의 `kustomize.images`를 직접 수정한다. annotation은 제거했지만 Image Updater 프로세스 자체는 살아있었고, 이전에 설정한 `1322857` 값을 계속 복원하고 있었다.

```bash
# 즉시 종료
kubectl scale deployment argocd-image-updater-controller -n argocd --replicas=0

# kustomize override 제거
kubectl patch application giftify -n argocd --type=merge \
  -p='{"spec":{"source":{"kustomize":null}}}'

# sync → 드디어 0.0.23 배포 성공
```

---

## 5. 최종 해결: release 브랜치 기반 GitOps

### 왜 이 방식으로 갈아탔나

1. `argocd app set --kustomize-image`는 selfHeal 환경에서 사용 불가 (의도된 동작)
2. develop에 이미지 태그 커밋 → PR feature 브랜치에서 ahead/behind 꼬임
3. `.argocd-source.yaml` → 마찬가지로 develop에 커밋이 쌓임

### 업계 표준 조사

| 패턴 | 채택도 | 이력 오염 |
|------|--------|----------|
| **별도 Config 레포** | 가장 높음 (ArgoCD 공식 권장) | 없음 |
| **릴리즈 브랜치** | 중간 | develop은 깨끗 |
| **`.argocd-source.yaml`** | 낮음 | 최소 |

별도 Config 레포가 업계 표준이지만, 팀 프로젝트 규모에서는 오버킬. release 브랜치로 결정.

**참고 자료:**
- [ArgoCD Best Practices](https://argo-cd.readthedocs.io/en/stable/user-guide/best_practices/)
- [Config Repo Pattern](https://oneuptime.com/blog/post/2026-02-26-argocd-config-repo-pattern/view)
- [Git Branching Strategy for GitOps](https://oneuptime.com/blog/post/2026-02-26-argocd-git-branching-strategy-gitops/view)
- [Monorepo Pattern with ArgoCD](https://oneuptime.com/blog/post/2026-02-26-argocd-monorepo-pattern/view)

### 최종 구조

```
develop ─── feat ─── feat ─── feat
                          |
                     태그 v0.0.23
                          |
               CI: docker build + push (develop 코드)
                          |
               CI: release 브랜치 checkout
                   kustomize edit set image :0.0.23
                   commit + push [skip ci]
                          |
release ─── deploy:0.0.22 ─── deploy:0.0.23
                                    |
                               ArgoCD 감시
                            (selfHeal 충돌 없음)
```

### CI deploy job (최종 버전)

```yaml
deploy:
  name: Update release branch
  needs: [docker]
  if: startsWith(github.ref, 'refs/tags/v')
  runs-on: ubuntu-latest
  timeout-minutes: 5
  permissions:
    contents: write
  steps:
    - uses: actions/checkout@v4
      with:
        ref: release
        fetch-depth: 0

    - name: Extract tag
      id: tag
      run: echo "version=${GITHUB_REF#refs/tags/v}" >> $GITHUB_OUTPUT

    - name: Update image tag in overlays
      run: |
        IMAGE="ghcr.io/prgrms-be-adv-devcourse/beadv4_4_team201_be/api-server"
        TAG="${{ steps.tag.outputs.version }}"
        cd infra/k3s/overlays/prod
        kustomize edit set image "${IMAGE}:${TAG}"
        cd ../staging
        kustomize edit set image "${IMAGE}:${TAG}"

    - name: Commit and push to release
      run: |
        git config user.name "github-actions[bot]"
        git config user.email "github-actions[bot]@users.noreply.github.com"
        git add -A
        git diff --cached --quiet && echo "No changes" && exit 0
        git commit -m "deploy: v${{ steps.tag.outputs.version }} [skip ci]"
        git push origin release
```

### 이전 방식과 비교

| | WIF + IAP 방식 (폐기) | release 브랜치 방식 (채택) |
|---|---|---|
| 의존성 | WIF, IAP, gcloud, argocd CLI | Git push만 |
| CI 시간 | ~15분 (SSH 연결 포함) | ~1분 |
| selfHeal 충돌 | 있음 | 없음 |
| develop 이력 | 깨끗 | 깨끗 |
| 복잡도 | 높음 | 낮음 |

---

## 6. 함정 모음: 이 과정에서 밟은 모든 지뢰

### 인프라 함정

1. **프로젝트 ID ≠ 프로젝트 번호**: `<PROJECT_ID>`은 ID, WIF에는 `<PROJECT_NUMBER>`(번호) 필요
2. **IAM Credentials API 미활성화**: WIF 첫 실행 시 `iamcredentials.googleapis.com` API가 꺼져있어서 인증 실패. `gcloud services enable` 필요
3. **VM에 argocd CLI 미설치**: k3s 환경에서 argocd는 컨테이너 내부에만 존재. `kubectl exec`으로 우회
4. **argocd-server가 ClusterIP**: VM 호스트에서 localhost:8080 접근 불가. `kubectl exec`으로 pod 내부에서 실행
5. **prod/staging ArgoCD 비밀번호 상이**: 초기 비밀번호가 변경된 상태. 리셋 필요
6. **ArgoCD repo-server Unknown 상태**: VM 재시작 후 repo-server가 복구 안 됨. rollout restart 필요
7. **kustomize 보안 제약**: overlay에서 `../../base/` 경로의 파일 참조 불가. 파일 복사로 해결

### CI/CD 함정

8. **`set -e` + `&&` + `--retry-limit` 충돌**: `set -e`가 argocd sync의 non-zero exit를 잡아서 retry 전에 중단
9. **`cd.yml` 분리 시 `workflow_run.head_branch` 문제**: 태그 푸시 시 `head_branch`가 태그명이 아닌 브랜치명(`develop`)으로 설정됨. `workflow_run`으로는 태그 트리거 감지 불가
10. **`app wait --timeout 300` 부족**: Spring Boot startupProbe가 최대 630초까지 걸릴 수 있음
11. **merge queue와 force push 충돌**: rebase 후 push할 때마다 PR이 CONFLICTING 상태

### ArgoCD 함정

12. **`argocd app set --kustomize-image`는 임시 override**: selfHeal이 60초마다 되돌림. 프로덕션 배포에 사용 불가 (ArgoCD 공식 문서에 명시)
13. **Image Updater가 아직 살아있었음**: `replicas: 0` 패치는 giftify Application의 관리 범위 밖. 수동 `kubectl scale` 필요
14. **Image Updater의 `write-back-method: argocd`**: Application의 kustomize.images를 직접 수정. annotation 제거만으로는 불충분, 프로세스 자체를 죽여야 함
15. **Application `targetRevision` 변경이 자동 반영 안 됨**: `application.yaml`을 release 브랜치에 커밋했지만, ArgoCD가 develop을 보고 있으므로 자기 자신의 설정 변경을 감지 못함. 수동으로 `argocd app set --revision release` 필요

---

## 7. 타임라인

| 시각 | 작업 | 결과 |
|------|------|------|
| 시작 | 플랜 작성 (WIF + IAP + argocd CLI) | office-hours + eng-review 완료 |
| +30m | Phase 1: GCP 인프라 설정 | WIF Pool/Provider/SA 생성 완료 |
| +40m | Phase 2: GitHub Secrets 등록 | 5개 등록 완료 |
| +50m | PR #455 머지 + v0.0.22 태그 | deploy job 실패 — IAM Credentials API 미활성화 |
| +55m | API 활성화 + rerun | 실패 — `argocd: command not found` |
| +60m | VM에 argocd CLI 설치 + rerun | 실패 — `connect: connection refused` (ClusterIP) |
| +70m | PR #456 머지 (kubectl exec 전환) | 실패 — prod 비밀번호 틀림 |
| +80m | 비밀번호 리셋 + Secret 업데이트 + rerun | staging 성공, prod 실패 — repo-server connection refused |
| +90m | v0.0.22 태그 재생성 + rerun | staging 성공, prod `app set` 실패 — kustomize build 오류 |
| +100m | PR #457 머지 (kustomize 경로 수정 + && 체이닝) | staging 성공, prod sync 실패 — "another operation in progress" |
| +110m | PR #458 머지 (shell for 루프 retry) | staging 성공, prod sync 성공하지만 wait 타임아웃 |
| +120m | Pod 이미지 확인 | staging: 0.0.22, prod: `1322857` (예상 밖 태그) |
| +130m | `1322857` 출처 조사 | CI에서 생성한 적 없음. Image Updater가 설정한 값 |
| +140m | PR #459 머지 (overlay images 제거) | selfHeal이 여전히 되돌림 |
| +150m | 수동 `app set :0.0.22` + 60초 관찰 | 설정됨 → 60초 후 `1322857`로 되돌아감 |
| +160m | Deep research: selfHeal + kustomize-image | ArgoCD 의도된 동작 확인 |
| +170m | 업계 표준 조사 | 별도 Config 레포 > release 브랜치 > .argocd-source |
| +180m | release 브랜치 방식으로 전환 결정 | |
| +190m | release 브랜치 생성 + ci.yml 전면 교체 | PR #460 머지 |
| +200m | v0.0.23 태그 → CI 성공 | release 브랜치에 커밋 확인 |
| +210m | Pod 확인 | staging: 0.0.23, prod: 아직 `1322857` |
| +220m | ArgoCD targetRevision 수동 변경 | develop → release |
| +230m | kustomize override 제거 시도 | 계속 `1322857`로 복원됨 |
| +240m | ArgoCD 전체 재시작 + 캐시 초기화 | 여전히 복원됨 |
| +250m | **Image Updater 발견 — 아직 Running!** | `kubectl scale --replicas=0` |
| +255m | kustomize override 제거 + sync | **prod: 0.0.23 배포 성공** |

---

## 8. 교훈

### 기술적 교훈

1. **ArgoCD `argocd app set`은 프로덕션 배포에 쓰지 마라.** 공식 문서에 dev/test용이라고 명시되어 있다. selfHeal이 되돌린다.

2. **GitOps에서 이미지 태그는 Git에 커밋해야 한다.** CLI override, API 호출 등 Git 밖에서 상태를 변경하면 selfHeal과 충돌한다.

3. **"비활성화"와 "제거"는 다르다.** Image Updater의 annotation을 제거하고 replicas=0 패치를 추가해도, 패치가 적용되는 경로와 실제 배포 경로가 다르면 의미 없다. **프로세스가 실제로 죽었는지 확인**해야 한다.

4. **모노레포에서 ArgoCD Application이 관리하는 범위를 명확히 이해해야 한다.** `infra/k3s/overlays/prod`와 `infra/k3s/argocd`는 다른 경로이고, 하나를 바꿔도 다른 하나에 자동 반영되지 않는다.

### 프로세스 교훈

5. **로컬에서 충분히 검증하지 않고 머지하면 PR이 기하급수적으로 늘어난다.** 이 작업에서 PR 6개(#455~#460)를 머지했는데, 로컬에서 수동 검증을 먼저 했으면 2개로 충분했다.

6. **디버깅 시 "왜 안 되는지"보다 "무엇이 이 상태를 만드는지"를 먼저 확인하라.** `1322857`의 출처를 찾는 데 시간을 허비했는데, `kubectl get pod -n argocd`로 Image Updater가 살아있는지 확인하는 게 먼저였다.

---

## 9. 최종 상태

### 남은 작업

- staging VM에서도 Image Updater 수동 종료
- ArgoCD kustomization 수동 재적용 (replicas=0 패치 반영)
- 불필요한 GitHub Secrets 정리 (WIF/ArgoCD 관련 4개)
- GCP WIF 리소스 정리 (Pool, Provider, SA)

### 롤백 절차

```bash
# ArgoCD targetRevision을 release → develop으로 되돌리기
argocd app set giftify --revision develop
argocd app sync giftify --prune
```
