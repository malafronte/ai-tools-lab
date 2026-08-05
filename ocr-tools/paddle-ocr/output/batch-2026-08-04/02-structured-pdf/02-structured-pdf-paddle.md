<!-- PAGINA 1 -->

## 2  Technical  Performance  

## Overview 

Al models improved rapidly in 2025,with benchmark scores rising across language,reasoning,coding,and math.However,evaluations are being outpacedby the progress they were built to measure,and benchmarks face growing questions about their reliability.Even with those limitations,a clear pattern emerges:the gap betweent top models shrinking.This narrowing extends geographically,as the dist tance between top U.S.and Chinese models has closed almost completely.With capability no longer a clear differentiator,competitive pressure shifting toward cost,reliability,and real-l-world In professional domains,evaluations in tax legal and corporate finance show stronger performance some areas than others.The range of what AI systems can do is also AI agents are improving,but still fail roughly one in three attempts.Video generation models are no longer just producing realisticlooking content;some are beginning to learn how the physical world actually works,progress that could help bring AI into physical spaces.That transition is still early,as robots struggle in unstructured environments,though autone nomous vehicles are a notable exception,having reached mass -scale deployment with promising early safety records.Overall,Al's technical advancement is a story of wonder and speed,faster than many of the evaluation,governance,and adoption frameworks discussed in later chapters.



<!-- PAGINA 2 -->

Contents   
  
Chapter Highlights 71  
Timeline:Significant Model Releases 73  
2.1Overall Performance Trends 75  
Technical Performance   
Benchmarks vs.Human   
Performance 75  
Closed-Vs.Open-Weight Models 76  
US VS.China Technical Performance 77  
Model Performance Convergesat   
the Frontier 78  
Benchmarking AI 78  
2.2Language 81  
Understanding 81  
MMLU::MassiveMultitask   
Language eUnderstanding 81  
Generation 82  
Arena Leaderboard 82  
Specialized Language Tasks 83  
RAG:Retrieval Augment   
Generation 83  
Berkeley Function Calling   
Leaderboard 84  
MTEB:Massive Text   
Embedding Benchmark 85  
Highlight:The Gap Between   
Long Context Windows and   
Deep Understanding 86  
2.3Image and Video 87  
Understanding 87  
MVBench 87  
Video-MMMU 88  
Generation 89  
Arena:Vision 90

Video-Bench 90  
VBench-2.091  
Highlight: Progress in Video   
Generation 92  
2.4Reasoning 93  
General Reasoning 93  
MMMU: A Massive Multi  
discipline Multimodal   
Understanding and Reasoning   
Benchmark for Expert AGI 93  
GPQA:A Graduate e-Level   
Google-Proof Q&A Benchmark 94  
ARC-AGI-295  
Humanity's Last Exam 95  
Highlight:Time Understanding   
in MLLMs 96  
Planning 98  
PlanBench 98  
2.5Performance in SpecificDomains 100  
Software 100  
SWE-bench 100  
Terminal-Bench 101  
Vibe Code Bench 102  
Mathematics 103  
FrontierMath 103  
MathArena 103  
Highlight:TheoremProving 104  
Finance 106  
TaxEval 106  
MortgageTax 107  
CorpFin 108  
Finance Agent 109  
Law 110  
CaseLaw 110

<!-- PAGINA 3 -->

## LegalBench 

111  
2.6 AI Agents   
  
GAIA 112  
OSWorld 112  
WebArena 113  
MLE-bench 113  
CyBench 114  
115  
T-bench   
  
115  
2.7 Robotics and Autonomous Motion 116  
Robotics   
  
116  
RLBench   
  
116  
BEHAVIOR-1K 116  
Highlight:HumanoidRobotics 118  
Highlight:Physical Al andFoundation   
Models forRobotics 120  
Self-Driving Cars 121  
Deployment 121  
Technical Innovations and New Benchmarks 122  
Safety 123

<div style="text-align: center;"><img src="imgs/img_in_image_box_730_33_1224_1584.jpg" alt="Image" width="40%" /></div>


<!-- PAGINA 4 -->

# Chapter Highlights 

1AI capability is outpacing the benchmarks designed to measure it, and surpassing human-level performance.Frontier models gained 30 percentage points in a single year on Humanity's Last Exam, a benchmark built to be hard for Al and favorable to human experts. Evaluations intended to be challenging for years are saturated in months, compressing the window in which benchmarks remain useful for tracking progress.



2Top model performance is converging, with 4 companies now clustered within 25 Elo points (inspired by chess ratings)whenratedagainstoneanother byhumanvoting intheArena Leaderboard and benchmark.As ofMarch 2026, Anthropic (1,503), xAl (1,495), Google (1,494),OpenAI (1,481), Alibaba (1,449), and DeepSeek (1,424) all occupy the top tier of the Arena Elo ratings, shifting competitive pressure toward cost, reliability, and domain-specific performance.3The open model performance gap reopened in 2025 after briefly closing in 2024. As of March 2026,the top closed model leads the top open model by 3.3%, up from 0.5% in August 2024. Six of the top ten models on the Arena Leaderboard are now closed.



4The U.S.-China AI model performance gap has effectively closed. U.S. and Chinese models have traded places at the top of performance rankings multiple times since early 2025. In February 2025,DeepSeek-R1briefly matched the top U.S.model. As of March 2026, the top U.S. model leads by 2.7%,with a gap that fluctuated over the past t year while remaining in the single digits.

5The benchmarks used to measure AI progress facegrowingreliabilityandgamingconcerns,with error rates up to 42%on widely used evaluations.A review found invalid question rates ranging from 2%on MMLU Math to 42%on GSM8K. Separate research suggests that Arena leaderboard standing may partly reflect adaptation to the platform rather than general capability.6Video generation models are starting to capture how objects behave.Google DeepMind's Veo 3,tested across more than 18,000generated videos, demonstrated abilities like simulating buoyancy and solving mazes without being trained on those tasks.

7AI lmodels can win a gold medal at the International Mathematical Olympiad but still can't reliably tell time,illustrating what researchers call jagged intelligence.Gemini Deep Think scored 35points (gold)at the 2025IMO,working end to end in natural language within the 4.5hour time limit,up from the 28-point silver achieved in 2024. On ClockBench, the top model read analog clocks correctly 50.6%of the time,compared with 90.1% for humans.

8Al models areexpanding into professional domains, showing performance ranging from 60to 90% in evaluations in tax,mortgage processing,corporate finance, and legal reasoning.The performance of the top 15models is separated by as little as 3 percentage points in each benchmark. These kinds of domains where high competency and reliability are required remain a great challenge for Al models.



<!-- PAGINA 5 -->

9Al agents advanced from answering questions to completing tasks in 2025, though they still fail roughly one in three attempts on structured benchmarks. On OsWorld, which tests agents on real computer tasks across operating systems, accuracy rose from roughly 12% to 66.3%, within 6percentage points of human performance.



10Robots still fail at most household tasks, even as they excel in controlled environments. Robots succeed in only 12% of real household tasks, highlighting how far Al is from mastering the physical world. On RLBench, robotic manipulation in software-based simulations has reached 89.4% success,but the gap between predictable lab settings and unpredictable household environments is wide.

11Autonomous vehicles reached mass-scale deployment in 2025.Waymo reached approximately 450,000 weekly trips across five U.S. cities. In China, Apollo Go completed 11 million fully driverless rides, a 175% year-over-year increase. European operators are active but comparable deployment data is not publicly available, limiting the global picture. Deployments so far are in areas with generally favorable weather and humans are available off-site to take over when necessary.



<div style="text-align: center;"><img src="imgs/img_in_image_box_0_842_1224_1582.jpg" alt="Image" width="100%" /></div>


<!-- PAGINA 6 -->

# Timeline:Significant Model  Releases  

|Company | 2025 |  |
|---|---|---|
|Open AI | 1 | 2|
|Google DeepMind | 3 | 4|
|ANTHROPIC | 2 | 5|
|DeepSeek | 1 | 2|
|Mistral |   | 3|
|NVIDIA | 1 | 5|
|xAI |   | 6|

<!-- PAGINA 7 -->

<div style="text-align: center;"><img src="imgs/img_in_image_box_0_7_1219_1582.jpg" alt="Image" width="99%" /></div>


<!-- PAGINA 8 -->

### 2.1 Overall Performance Trends 

This sectioexamies paternsin Al perormance,romthe pace at which modls areraching human-level baselines to how competition among leading models and countries has narrowed. It also assesses where the tools used to measure this progress are themselves falling short. To enable comparison across diverse valuation tasks, performance metrics are scaled to a common reference point. The scaling methodology,developed by the Al Index team, calibrates each benchmark so that the best-performing model in a given year is measured as a percentage of the established human baseline for that task. For example, using this approach, a value of 105% indicates that a model performs 5% better than the human baseline. The benchmarks included in this analysis represent tasks that can be structurally evaluated. It may not fully capture the breadth of capabilities required for real-world Al deployment. The Benchmarking Al subsection later in this section explores these limitations in detail.



### Technical Performance Benchmarks vs.Human Performance 

Al performance continued to improve across a broad set of benchmark categories in2025,with some of the largest gains appearing on tasks that were well below human baseline performance just a few years ago (Figure 2.1.1).Frontier systems now meet or exceed established human performance levels on long-running benchmarks, including ImageNet, SuperGLUE, and MMLU. Since last year's report, several benchmarks designed to test more advanced reasoning have reached or approached the human benchmark, including PhD-level science questions (GPQA Diamond), multimodal reasoning (MMMU), and mathematical reasoning (AIME). Models are still performing below the baseline in the areas of autonomous software engineering (SWE-bench Verified) and agent-based multimodal computer use (OSWorld), but the pace of improvement is rapidly accelerating. On SWE-bench Verified,for example, performance rose from approximately 60% in 2024 to close to 100% in 2025.



<div style="text-align: center;"><img src="imgs/img_in_image_box_11_1000_1221_1583.jpg" alt="Image" width="98%" /></div>


<!-- PAGINA 9 -->

<div style="text-align: center;">Select Al Index technical performance benchmarks vs. human performance Source: AI Index, 2026|Chart: 2026 A Index reort  </div>


|Year | Image classification (ImageNet Top-5) (%) | English language understanding (SuperGLUE) (%) | Multitask language understanding (MMLU) (%) | Phd-level science questions (GPQA Diamond) (%) | Agent multimodal computer use (OSWorld) (%) | Autonomous software engineering (SWE-bench Verified) (%) | Visual reasoning (VQA) (%) | Medium-level reading comprehension (SQuAD 2.0) (%) | Competition-level mathematics (MATH) (%) | Multimodal understanding and reasoning (MMM) (%) | Mathematical reasoning (AIME) (%)|
|---|---|---|---|---|---|---|---|---|---|---|---|
|2012 | 89 |   |   |   |   |   |   |   |   |   |  |
|2013 | 90 |   |   |   |   |   |   |   |   |   | 99|
|2014 | 93 |   |   |   |   |   |   |   |   |   | -99|
|2015 | 96 |   |   |   |   |   |   |   |   |   |   | <99|
|2016 | 98 |   |   |   |   |   |   |   |   |   | >99|
|2017 | 99 |   |   |   |   |   |   |   |   |   / 80 |  |
|2018 | 100 |   |   |   |   |   |   |   |   |   / -80 |  |
|2019 | 101 | 92 | 35 | 35 | 92 | 92 | 92 | 92 | 92 | 90 | 99|
|2020 | 101 | 98 | 58 | 58 | 98 | 98 | 98 | 98 | 98 | 100 | 100|
|2021 | 101 | 99 | 65 | 65 | 99 | 99 | 99 | 99 | 99 | 100 | 100|
|2022 | 100 | 99 | 80 | 80 | 99 | 99 | 99 | 99 | 98 | 100 | 100|
|2023 | 100 | 98 | 90 | 90 | 98 | 98 | 98 | 98 | 97 | 100 | 100|
|2024 | 100 | 97 | 98 | 97 | 97 | 97 | 97 | 97 | 96 | 100 | 100|
|2025 | 100 | 96 | 100 | 100 | 96 | 96 | 96 | 96 | 95 | 100 | 100|

<div style="text-align: center;">Figure 2.1.1</div>


### Closed- vs. Open-Weight Models 

The performance gap between leading closed-weight and open-weight models has fluctuated over the past three years,with open-weight systems closing in and then falling behind as new proprietary models are releasedFure2.1.).IMa223,te ladlod-witmodlGT-4-31)outprmdthetop open-weight model(Vicuna-13B) by 174 points (15.2%)onthe Arena Leaderboard.Strongeropen-weight releases, including Mixtral, WizardLM, and Llama-3.1-405B, narowed the gap to just 7 points (0.5%) by August 2024.Over the past year,that trend reversed with the arrival of new closed-weight frontier systems such as o1-preview and Gemini 2.5 Pro. As of March 2026, the top closed-weight model, Claude Opus 4.6(1,503), led the top open-weight model GLM-5 (1,454) by 49 points (3.4%).While closed-weight models stil lead, open-weight models are far more competitive than they were a few years ago.

<!-- PAGINA 10 -->

|Date | gpt-4-0314 | gpt-4-0125-preview | imxtral-8x7b-instruct-v0.1 | llama-3.1-405b-instruct-fp8 | of-preview | qwen3-235b-a22b-instruct-2507 | gpt-5-high | clade-opus-4-6 thinking | 1503, top closed model | 1454, top open model|
|---|---|---|---|---|---|---|---|---|---|---|
|2023-May |   |   |   |   |   |   |   |   | 1140 | 1145|
|2023-Sep |   |   |   |   |   |   |   |   | 1090 | 1180|
|2024-Jan | 1310 | 1315 |   |   |   |   |   |   | 1050 | 1200|
|2024-May | 1325 | 1325 |   |   |   |   |   |   | 1020 | 1225|
|2024-Sep | 1325 | 1325 |   |   |   | 1375 | 1380 |   |   | 1325|
|2025-Jan | 1325 | 1325 |   |   |   | >1400 | 1400 |   |   | 1380|
|2025-May |   |   |   |   |   |   | 1475 | 1450 |   | 1400|
|2025-Sep |   |   |   |   |   |   | 1450 | 1460 |   | 1410|
|2026-Jan |   |   |   |   |   |   | 1450 | >1450 |   | 1425|

Figure 2.1.22

### US vs. China Technical Performance 

TheUnited Statessubstantial lad i223 shrank considerably byearly225,and theperormance gap has remained ow sicetn(ure 2.1.3).InFbruar25,epSek-R1(1)trailed the leading US.model (o1-2024-12-17, 1,405) by just5 Arena points (0.4%).As of March 2026,the top U.S.model (Claude Opus 4.6,103)led thetop Cise modl(Dola-ed-2.0Preview,144) by 39points (2.7%).Ovrth past year,thegaphasfuctuatedbetwen nearpaity and lowsingle digits.Thisconvergence is particularly notable because it has emerged from two distinct development environments and institutional contexs,including the research dynamics examined in Chapter1and the investment paterns discussed in Chapter 4.

<div style="text-align: center;">ource: Arena,2026Chart:2026 Al Index reor   </div>


|Date | qwen3-235b-a22b-instruct-2507 | qwen3-235b-a22b-instruct-2509 | qwen-14b-chat | qwen-14b-chat | qwen-14b-chat | qwen2-14b-chat | qwen-14b-chat | qwen-14B-chat | qwen-14B-chat | qwen-14B-chat | qwln-14b-chat | qwln-14b-chat | qwln-14b-chat|
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
|2023-May | 1320 | 1320 | 1000 | 1000 | 1000 | 10000 | 10000 | 10000 | 0 | 0 | 0 | 0 | 0|
|2023-Sep | 1315 | 1315 | 1120 | 1120 | 1120 | 1170 | 1170 | 1170 | 0 | 0 | 0 | 0 | 0|
|2014-Jan | 1310 | 1310 | 1220 | 1220 | 1220 | 1250 | 1250 | 1250 | 0 | 0 | 0 | 0 | 0|
|2004-Jan | 1325 | 1325 | 1220 | 1220 | 1220 |   |   |   |   |   |   |   |  |
|2004-Sep | 1325 | 1325 | 1220 |   |   | 1250 | 1250 | 1250 |   |   |   |   |  |
|2004-Sep | 1380 | 1380 | 1220 |   |   | 1250 | 1320 | 1320 |   |   |   |   |  |
|2005-Jan | 1390 | 1390 | 1220 |   |   | 1320 | 1320 | 1320 |   |   |   / |   |  |
|2005-Sep | 1480 | 1480 | 1220 |   |   | 1320 | 0 | 0 | 0 | 0 | / |   |  |
|2005-Sep | 1460 | 1460 | 1220 |   |   | 1320 | 400 | 400 | 0 | 0 | / |   |  |
|2006-Jan | 1480 | 1480 | 1220 | 1220 | 1220 1220 | 1320 | 1320 | 1320 | 0 | 0 | / |   |  |
|2006-Sep | 1480 | 1480 | 1220 1220 | 1220 1220 | 1220 0 | 1320 | 1320 | 1320 1220 | 0 | 0 | / |   |  |
|2006-Sep-4-6 | 1480 | 1480 | 1220 | / |   | 1320 | 1320 | 1325 | 1220 | 0 | / |   |  |

Source: the Arenahistorical leaderboard (Public,StyleControl On),exported in March226.