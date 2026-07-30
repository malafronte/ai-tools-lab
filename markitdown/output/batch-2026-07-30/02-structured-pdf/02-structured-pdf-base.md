AI INDEX REPORT 2026
2
Technical
Performance
Overview
AI models improved rapidly in 2025, with benchmark scores
rising across language, reasoning, coding, and math. However,
evaluations are being outpaced by the progress they were built
to measure, and benchmarks face growing questions about their
reliability. Even with those limitations, a clear pattern emerges:
the gap between top models is shrinking. This narrowing
extends geographically, as the distance between top U.S. and
Chinese models has closed almost completely. With capability
no longer a clear di(cid:94)erentiator, competitive pressure is shifting
toward cost, reliability, and real-world usefulness. In professional
domains, evaluations in tax, legal reasoning, and corporate
(cid:93)nance show stronger performance in some areas than others.
The range of what AI systems can do is also expanding. AI
agents are improving, but still fail roughly one in three attempts.
Video generation models are no longer just producing realistic-
looking content; some are beginning to learn how the physical
world actually works, progress that could help bring AI into
physical spaces. That transition is still early, as robots struggle
in unstructured environments, though autonomous vehicles are
a notable exception, having reached mass-scale deployment
with promising early safety records. Overall, AI’s technical
advancement is a story of wonder and speed, faster than
many of the evaluation, governance, and adoption frameworks
discussed in later chapters.
68

   2 TECHNICAL PERFORMANCE  |  AI INDEX REPORT 2026
Contents
| Chapter Highlights                         | 71  | Video-Bench | 90  |
| ------------------------------------------ | --- | ----------- | --- |
|                                            |     | VBench-2.0  | 91  |
| Timeline: Signi(cid:93)cant Model Releases | 73  |             |     |
Highlight: Progress in Video
| 2.1 Overall Performance Trends | 75  | Generation | 92  |
| ------------------------------ | --- | ---------- | --- |
Technical Performance
|     |     | 2.4 Reasoning | 93  |
| --- | --- | ------------- | --- |
Benchmarks vs. Human
|                                |     | General Reasoning      | 93  |
| ------------------------------ | --- | ---------------------- | --- |
| Performance                    | 75  |                        |     |
| Closed- vs. Open-Weight Models | 76  | MMMU: A Massive Multi- |     |
discipline Multimodal
| US vs. China Technical Performance | 77  |     |     |
| ---------------------------------- | --- | --- | --- |
Understanding and Reasoning
Model Performance Converges at
|              |     | Benchmark for Expert AGI | 93  |
| ------------ | --- | ------------------------ | --- |
| the Frontier | 78  |                          |     |
GPQA: A Graduate-Level
| Benchmarking AI          | 78  |                                |     |
| ------------------------ | --- | ------------------------------ | --- |
|                          |     | Google-Proof Q&A Benchmark     | 94  |
| 2.2 Language             | 81  | ARC-AGI-2                      | 95  |
| Understanding            | 81  | Humanity’s Last Exam           | 95  |
| MMLU: Massive Multitask  |     | Highlight: Time Understanding  |     |
in MLLMs
| Language Understanding | 81  |          | 96  |
| ---------------------- | --- | -------- | --- |
| Generation             | 82  | Planning | 98  |
| Arena Leaderboard      | 82  |          |     |
PlanBench
98
| Specialized Language Tasks | 83  |                                           |     |
| -------------------------- | --- | ----------------------------------------- | --- |
|                            |     | 2.5 Performance in Speci(cid:74)c Domains | 100 |
RAG: Retrieval Augment
|            |     | Software  | 100 |
| ---------- | --- | --------- | --- |
| Generation | 83  |           |     |
|            |     | SWE-bench | 100 |
Berkeley Function Calling
84
| Leaderboard |     | Terminal-Bench  | 101 |
| ----------- | --- | --------------- | --- |
|             |     | Vibe Code Bench | 102 |
MTEB: Massive Text
| Embedding Benchmark | 85  | Mathematics  | 103 |
| ------------------- | --- | ------------ | --- |
|                     |     | FrontierMath | 103 |
Highlight: The Gap Between
| Long Context Windows and  |     | MathArena                  | 103 |
| ------------------------- | --- | -------------------------- | --- |
| Deep Understanding        | 86  |                            |     |
|                           |     | Highlight: Theorem Proving | 104 |
|                           |     | Finance                    | 106 |
87
2.3 Image and Video
|               |     | TaxEval     | 106 |
| ------------- | --- | ----------- | --- |
| Understanding | 87  |             |     |
|               |     | MortgageTax | 107 |
87
MVBench
|            |     | CorpFin       | 108 |
| ---------- | --- | ------------- | --- |
| Video-MMMU | 88  |               |     |
|            | 89  | Finance Agent | 109 |
Generation
|               |     | Law     | 110 |
| ------------- | --- | ------- | --- |
| Arena: Vision | 90  |         |     |
|               |     | CaseLaw | 110 |
69

CONTENTS | 2 TECHNICAL PERFORMANCE | AI INDEX REPORT 2026
LegalBench 111
2.6 AI Agents 112
GAIA 112
OSWorld 113
WebArena 113
MLE-bench 114
CyBench 115
-bench 115
2.7 Robotics and Autonomous Motion 116
Robotics 116
RLBench 116
BEHAVIOR-1K 116
Highlight: Humanoid Robotics 118
Highlight: Physical AI and Foundation
Models for Robotics 120
Self-Driving Cars 121
Deployment 121
Technical Innovations and New Benchmarks 122
Safety 123
70

2 TECHNICAL PERFORMANCE | AI INDEX REPORT 2026
Chapter Highlights
Contents
1 AI capability is outpacing the benchmarks designed to measure it, and surpassing human-level
performance. Frontier models gained 30 percentage points in a single year on Humanity’s Last
Exam, a benchmark built to be hard for AI and favorable to human experts. Evaluations intended to
be challenging for years are saturated in months, compressing the window in which benchmarks
remain useful for tracking progress.
2 Top model performance is converging, with 4 companies now clustered within 25 Elo points
(inspired by chess ratings) when rated against one another by human voting in the Arena
Leaderboard and benchmark. As of March 2026, Anthropic (1,503), xAI (1,495), Google (1,494),
OpenAI (1,481), Alibaba (1,449), and DeepSeek (1,424) all occupy the top tier of the Arena Elo
ratings, shifting competitive pressure toward cost, reliability, and domain-speci(cid:93)c performance.
3 The open model performance gap reopened in 2025 after brie(cid:73)y closing in 2024. As of March
2026, the top closed model leads the top open model by 3.3%, up from 0.5% in August 2024. Six
of the top ten models on the Arena Leaderboard are now closed.
4 The U.S.-China AI model performance gap has e(cid:72)ectively closed. U.S. and Chinese models have
traded places at the top of performance rankings multiple times since early 2025. In February
2025, DeepSeek-R1 brie(cid:92)y matched the top U.S. model. As of March 2026, the top U.S. model
leads by 2.7%, with a gap that (cid:92)uctuated over the past year while remaining in the single digits.
5 The benchmarks used to measure AI progress face growing reliability and gaming concerns,
with error rates up to 42% on widely used evaluations. A review found invalid question rates
ranging from 2% on MMLU Math to 42% on GSM8K. Separate research suggests that Arena
leaderboard standing may partly re(cid:92)ect adaptation to the platform rather than general capability.
6 Video generation models are starting to capture how objects behave. Google DeepMind’s
Veo 3, tested across more than 18,000 generated videos, demonstrated abilities like simulating
buoyancy and solving mazes without being trained on those tasks.
7 AI models can win a gold medal at the International Mathematical Olympiad but still can’t
reliably tell time, illustrating what researchers call jagged intelligence. Gemini Deep Think
scored 35 points (gold) at the 2025 IMO, working end to end in natural language within the 4.5-
hour time limit, up from the 28-point silver achieved in 2024. On ClockBench, the top model read
analog clocks correctly 50.6% of the time, compared with 90.1% for humans.
8 AI models are expanding into professional domains, showing performance ranging from 60
to 90% in evaluations in tax, mortgage processing, corporate (cid:74)nance, and legal reasoning.
The performance of the top 15 models is separated by as little as 3 percentage points in each
benchmark. These kinds of domains where high competency and reliability are required remain a
great challenge for AI models.
71

CHAPTER HIGHLIGHTS | 2 TECHNICAL PERFORMANCE | AI INDEX REPORT 2026
9 AI agents advanced from answering questions to completing tasks in 2025, though they still fail
roughly one in three attempts on structured benchmarks. On OSWorld, which tests agents on
real computer tasks across operating systems, accuracy rose from roughly 12% to 66.3%, within 6
percentage points of human performance.
10 Robots still fail at most household tasks, even as they excel in controlled environments. Robots
succeed in only 12% of real household tasks, highlighting how far AI is from mastering the physical
world. On RLBench, robotic manipulation in software-based simulations has reached 89.4% success,
but the gap between predictable lab settings and unpredictable household environments is wide.
11 Autonomous vehicles reached mass-scale deployment in 2025. Waymo reached approximately
450,000 weekly trips across (cid:93)ve U.S. cities. In China, Apollo Go completed 11 million fully
driverless rides, a 175% year-over-year increase. European operators are active but comparable
deployment data is not publicly available, limiting the global picture. Deployments so far are
in areas with generally favorable weather and humans are available o(cid:94)-site to take over when
necessary.
72

Timeline: Signi(cid:93)cant Model
Releases
2025
Open AI
Google DeepMind
DeepSeek
Mistral
NVIDIA
xAI
AI21 Labs
Alibaba Cloud
Build.ai
Meta
Runway
73

2 TECHNICAL PERFORMANCE | AI INDEX REPORT 2026
Nov 12, 2025
GPT-5.1
Multimodal
GPT-5.1 delivered signi(cid:93)cant improvements in both
capability and e(cid:91)ciency. It runs faster than GPT-5,
scores higher on coding and reasoning benchmarks
(e.g., ~76.3% on SWE-bench Veri(cid:93)ed vs. ~72.8%),
and dynamically adjusts reasoning e(cid:94)ort based on
task complexity.
2026 Mar 25, 2025
Gemini 2.5 Pro
Multimodal
Gemini 2.5 was a major update from 2.0 that
expanded context to 1M tokens, delivered strong
reasoning and coding results (e.g., ~63.8% on
SWE-Bench Veri(cid:93)ed), and reached #1 on LMArena.
Sep 29, 2025
Claude Sonnet 4.5
LLM
Claude Sonnet 4.5 marked a major jump in real-
world capability—hitting 61.4% on OSWorld
computer-use tasks and 77.2%+ on SWE-bench
Veri(cid:93)ed. It also shipped new tooling, including
checkpoints, a VS Code extension, memory editing,
and the Claude Agent SDK, enabling developers to
build long-running autonomous work(cid:92)ows.
Jan 20, 2025
DeepSeek-R1
LLM
DeepSeek R1 introduced a reinforcement-learning
approach called GRPO, which trains reasoning
ability without relying on labeled data or a separate
critic model. By comparing groups of generated
outputs against prede(cid:93)ned rules, the method
reduces training complexity. The model’s strong
performance relative to higher-cost systems led
some investors to reassess the competitive dynamics
of the AI sector. Following its release, major U.S.
technology stocks experienced a temporary decline
of over one trillion dollars in market value amid
concerns that more e(cid:91)cient training methods could
a(cid:94)ect existing business models.
74

2 TECHNICAL PERFORMANCE | AI INDEX REPORT 2026
2.1 Overall Performance Trends
This section examines patterns in AI performance, from the pace at which models are reaching human-level
baselines to how competition among leading models and countries has narrowed. It also assesses where
the tools used to measure this progress are themselves falling short. To enable comparison across diverse
valuation tasks, performance metrics are scaled to a common reference point. The scaling methodology,
developed by the AI Index team, calibrates each benchmark so that the best-performing model in a given
year is measured as a percentage of the established human baseline for that task. For example, using
this approach, a value of 105% indicates that a model performs 5% better than the human baseline. The
benchmarks included in this analysis represent tasks that can be structurally evaluated. It may not fully
capture the breadth of capabilities required for real-world AI deployment. The Benchmarking AI subsection
later in this section explores these limitations in detail.
Technical Performance Benchmarks vs. Human Performance
AI performance continued to improve across a broad set of benchmark categories in 2025, with some of
the largest gains appearing on tasks that were well below human baseline performance just a few years ago
(Figure 2.1.1). Frontier systems now meet or exceed established human performance levels on long-running
benchmarks, including ImageNet, SuperGLUE, and MMLU. Since last year’s report, several benchmarks
designed to test more advanced reasoning have reached or approached the human benchmark, including
PhD-level science questions (GPQA Diamond), multimodal reasoning (MMMU), and mathematical reasoning
(AIME). Models are still performing below the baseline in the areas of autonomous software engineering
(SWE-bench Veri(cid:93)ed) and agent-based multimodal computer use (OSWorld), but the pace of improvement
is rapidly accelerating. On SWE-bench Veri(cid:93)ed, for example, performance rose from approximately 60% in
2024 to close to 100% in 2025.
75

120%
100%
80%
60%
40%
20%
0%
2012 2013 2014 2015 2016 2017 2018 2019 2020 2021 2022 2023 2024 2025
Image classi(cid:455)cation (ImageNet Top-5) Visual reasoning (VQA)
English language understanding (SuperGLUE) Medium-level reading comprehension (SQuAD 2.0)
Multitask language understanding (MMLU) Competition-level mathematics (MATH)
PhD-level science questions (GPQA Diamond) Multimodal understanding and reasoning (MMMU)
Agent multimodal computer use (OSWorld) Mathematical reasoning (AIME)
Autonomous software engineering (SWE-bench Veri(cid:455)ed)
76
)%(
enilesab
namuh
eht
ot
evitaler
ecnamrofreP
2.1 OVERALL PERFORMANCE TRENDS | TECHNICAL PERFORMANCE | AI INDEX REPORT 2026
Select AI Index technical performance benchmarks vs. human performance
Source: AI Index, 2026 | Chart: 2026 AI Index report
Human baseline
Figure 2.1.11
Closed- vs. Open-Weight Models
The performance gap between leading closed-weight and open-weight models has (cid:92)uctuated over the past
three years, with open-weight systems closing in and then falling behind as new proprietary models are
released (Figure 2.1.2). In May 2023, the leading closed-weight model (GPT-4-0314) outperformed the top
open-weight model (Vicuna-13B) by 174 points (15.2%) on the Arena Leaderboard. Stronger open-weight
releases, including Mixtral, WizardLM, and Llama-3.1-405B, narrowed the gap to just 7 points (0.5%) by
August 2024. Over the past year, that trend reversed with the arrival of new closed-weight frontier systems
such as o1-preview and Gemini 2.5 Pro. As of March 2026, the top closed-weight model, Claude Opus 4.6
(1,503), led the top open-weight model GLM-5 (1,454) by 49 points (3.4%). While closed-weight models still
lead, open-weight models are far more competitive than they were a few years ago.
1 In Figure 2.1.1, the values are scaled to establish a standard metric for comparing di(cid:94)erent benchmarks. The scaling function is calibrated such that
the performance of the best model for each year is measured as a percentage of the human baseline for a given task. A value of 105% indicates, for
example, that a model performs 5% better than the human baseline.

2.1 OVERALL PERFORMANCE TRENDS | TECHNICAL PERFORMANCE | AI INDEX REPORT 2026
1,550
1,500
1,450
1,400
1,350
1,300
1,250
1,200
1,150
1,100
2023-May 2023-Sep 2024-Jan 2024-May 2024-Sep 2025-Jan 2025-May 2025-Sep 2026-Jan
77
)ekil-olE(
erocs
anerA
Performance of top closed vs. open models on the Arena
Source: Arena, 2026 | Chart: 2026 AI Index report
claude-opus-4-6-thinking
1,503, top closed model
gpt-5-high
1,454, top open model
glm-5
qwen3-235b-a22b-instruct-2507
o1-preview
gpt-4-0125-preview
gpt-4-0314
llama-3.1-405b-instruct-fp8
mixtral-8×7b-instruct-v0.1
vicuna-13b
Figure 2.1.22
US vs. China Technical Performance
The United States’ substantial lead in 2023 shrank considerably by early 2025, and the performance gap has
remained narrow since then (Figure 2.1.3). In February 2025, DeepSeek-R1 (1,400) trailed the leading U.S.
model (o1-2024-12-17, 1,405) by just 5 Arena points (0.4%). As of March 2026, the top U.S. model (Claude
Opus 4.6, 1,503) led the top Chinese model (Dola-Seed-2.0 Preview, 1,464) by 39 points (2.7%). Over the
past year, the gap has (cid:92)uctuated between near parity and low single digits. This convergence is particularly
notable because it has emerged from two distinct development environments and institutional contexts,
including the research dynamics examined in Chapter 1 and the investment patterns discussed in Chapter 4.
1,500
1,400
1,300
1,200
1,100
1,000
2023-May 2023-Sep 2024-Jan 2024-May 2024-Sep 2025-Jan 2025-May 2025-Sep 2026-Jan Figure 2.1.33
2 Source: the Arena historical leaderboard (Public, Style Control On), exported in March 2026.
3 Source: the Arena historical leaderboard (Public, Style Control On), exported in March 2026.
)ekil-olE(
erocs
anerA
Performance of top United States vs. Chinese models on the Arena
Source: Arena, 2026 | Chart: 2026 AI Index report
claude-opus-4-6
gemini-3-pro 1,503, top US model
1,464, top China model
dola-seed-2.0-preview
qwen3-235b-a22b-instruct-2507
o1-preview
deepseek-r1
gpt-4-0314
glm-4-0520
qwen-14b-chat
chatglm-6b