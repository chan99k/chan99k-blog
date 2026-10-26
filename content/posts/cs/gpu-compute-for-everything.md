---
title: "그래픽카드 포괄임금제로 부려먹기"
summary: "GPU는 게임만을 위한 하드웨어가 아니다. 하드웨어 가속을 통해 브라우저 렌더링, 영상 인코딩, 머신러닝 추론까지 -- GPU를 \"포괄임금제\"로 최대한 활용하는 방법을 알아본다."
publishedAt: 2026-03-07
category: cs
tags: ["cs"]
status: draft
source: "vault:01-Projects/blog/drafts/그래픽카드 포괄임금제로 부려먹기.md"
---
## TL;DR

GPU는 게임만을 위한 하드웨어가 아니다. 하드웨어 가속을 통해 브라우저 렌더링, 영상 인코딩, 머신러닝 추론까지 -- GPU를 "포괄임금제"로 최대한 활용하는 방법을 알아본다.

---

## 1. 하드웨어 가속이란?

CPU 대신 **특화된 하드웨어(GPU, NPU 등)**에 연산을 위임하여 성능을 높이는 기법.

### 1.1 CPU vs GPU 아키텍처

```
CPU: 소수의 강력한 코어 (4~16개)
     -> 복잡한 분기/순차 처리에 최적화

GPU: 수천 개의 약한 코어 (1000~16000개)
     -> 단순 연산의 대규모 병렬 처리에 최적화
```

[TODO: CPU/GPU 코어 구조 비교 다이어그램]

### 1.2 언제 GPU가 유리한가

- [TODO: 행렬 연산, 벡터 연산 등 데이터 병렬성이 높은 작업]
- [TODO: 분기가 적고 동일 연산을 대량 데이터에 적용하는 경우]

---

## 2. 브라우저에서의 GPU 활용

### 2.1 CSS 하드웨어 가속

```css
/* [TODO: GPU 가속이 되는 속성 vs 안 되는 속성] */
/* GPU: transform, opacity, filter */
/* CPU: width, height, top, left */
```

- [TODO: 브라우저 Composite 레이어와 GPU 텍스처의 관계]
- [TODO: will-change 속성으로 GPU 레이어 힌팅]

### 2.2 WebGL / WebGPU

- [TODO: 3D 렌더링을 위한 WebGL 개요]
- [TODO: WebGPU -- 차세대 그래픽 API, Compute Shader 지원]

---

## 3. 영상/이미지 처리

- [TODO: 하드웨어 인코딩 (NVENC, Quick Sync) vs 소프트웨어 인코딩]
- [TODO: FFmpeg에서 GPU 가속 사용하기]
- [TODO: 실시간 스트리밍에서 GPU 가속의 중요성]

---

## 4. 머신러닝에서의 GPU

### 4.1 왜 GPU가 ML의 표준이 되었나

- [TODO: 딥러닝의 핵심 연산 = 행렬 곱셈 -> GPU의 병렬 코어에 최적]
- [TODO: CUDA, cuDNN, TensorRT 생태계]

### 4.2 추론(Inference)에서의 GPU 활용

```
// [TODO: CPU 추론 vs GPU 추론 속도 비교]
// 예: BERT 모델 latency 비교
```

- [TODO: 서버 사이드 GPU 추론 (NVIDIA T4, A100)]
- [TODO: 브라우저에서의 추론 (WebGPU + Transformers.js)]

---

## 5. 서버 사이드 GPU 활용

- [TODO: GPGPU -- General-Purpose GPU Computing]
- [TODO: 데이터베이스 쿼리 가속 (GPU-accelerated DB)]
- [TODO: 클라우드 GPU 인스턴스 비용 대비 효과]

---

## 정리

| 활용 분야 | GPU 이점 | 대표 기술 |
|-----------|---------|-----------|
| 브라우저 렌더링 | [TODO] | CSS transform, WebGPU |
| 영상 처리 | [TODO] | NVENC, FFmpeg |
| 머신러닝 | [TODO] | CUDA, TensorRT |
| 범용 계산 | [TODO] | OpenCL, Vulkan Compute |

---

## References

- [TODO: NVIDIA CUDA Programming Guide]
- [TODO: web.dev - GPU Accelerated Compositing]
- [TODO: WebGPU specification]
