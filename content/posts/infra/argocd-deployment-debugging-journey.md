---
title: "ArgoCD 배포 6시간 디버깅 여정: Flyway, Elasticsearch, 멀티레이어 장애 해결기"
summary: "K3s 클러스터에 ArgoCD를 도입한 직후, 배포가 실패하면서 6시간의 디버깅이 시작되었다. Flyway 마이그레이션 충돌, Elasticsearch 연결 실패, ArgoCD Sync 오류가 동시에 발생하는 멀티레이어 장애였다. 각 레이어를 체계적으로 분리하며 해결한 과정을 기록한다."
publishedAt: 2026-02-27
category: infra
tags: ["argocd", "kubernetes", "debugging", "flyway", "elasticsearch", "troubleshooting"]
status: draft
project: giftify
source: "vault:01-Projects/blog/260227-BLOG-19-argocd-deployment-debugging-journey.md"
---
## 요약

K3s 클러스터에 ArgoCD를 도입한 직후, 배포가 실패하면서 6시간의 디버깅이 시작되었다. Flyway 마이그레이션 충돌, Elasticsearch 연결 실패, ArgoCD Sync 오류가 동시에 발생하는 멀티레이어 장애였다. 각 레이어를 체계적으로 분리하며 해결한 과정을 기록한다.

## 배경

Giftify 프로젝트는 EC2 인스턴스에 K3s 클러스터를 운영하고 있다. GitHub Actions CI로 Docker 이미지를 빌드하고, ArgoCD Image Updater가 자동으로 신규 이미지를 감지하여 배포하는 GitOps 파이프라인을 구성했다.

## 장애 타임라인

### Layer 1: ArgoCD Sync 실패 (13:00)

ArgoCD 대시보드에서 Application이 `OutOfSync` 상태로 표시되었다. `kubectl` 로그를 확인하니 Pod가 `CrashLoopBackOff` 상태.

```
$ kubectl logs api-server-xxx -n giftify
Error: Flyway migration failed
```

### Layer 2: Flyway 마이그레이션 충돌 (14:00)

Flyway의 `schema_history` 테이블에 실패한 마이그레이션 기록이 남아 있어 재시도가 차단되었다. 로컬 개발 환경에서 추가한 마이그레이션 파일의 버전 번호가 프로덕션과 충돌했다.

### Layer 3: Elasticsearch 연결 실패 (15:30)

Flyway 문제를 해결한 후에도 애플리케이션이 기동하지 않았다. Spring Boot가 Elasticsearch 연결을 시도하면서 타임아웃이 발생했다. ES Pod가 메모리 부족으로 OOM Kill 되고 있었다.

### 해결 (18:30)

1. Flyway: 실패한 마이그레이션 레코드 삭제 후 재적용
2. Elasticsearch: `resources.limits.memory`를 512Mi → 1Gi로 증설
3. ArgoCD: `selfHeal: true` 설정으로 자동 복구 활성화

## 교훈

1. **멀티레이어 장애에서는 아래부터 해결**: 인프라(ES 메모리) → 데이터(Flyway) → 오케스트레이션(ArgoCD) 순서로 접근해야 한다.
2. **ArgoCD 로그만으로는 부족하다**: `kubectl logs`, `kubectl describe`, 실제 Pod 상태를 직접 확인해야 한다.
3. **Flyway 마이그레이션은 프로덕션 우선**: 로컬에서 실험적 마이그레이션을 추가할 때 프로덕션 버전 충돌을 방지하는 규칙이 필요하다.
4. **리소스 제한은 여유 있게**: Elasticsearch 같은 메모리 집약적 서비스는 K3s 환경에서도 충분한 메모리를 할당해야 한다.

## 참고자료

- [ArgoCD Troubleshooting](https://argo-cd.readthedocs.io/en/stable/operator-manual/troubleshooting/)
- [Flyway Repair Command](https://documentation.red-gate.com/fd/repair-184127464.html)
- [Elasticsearch Memory Settings](https://www.elastic.co/guide/en/elasticsearch/reference/current/important-settings.html)
- Giftify 인프라: `infra/k3s/base/apps/`, ArgoCD `application.yaml`
