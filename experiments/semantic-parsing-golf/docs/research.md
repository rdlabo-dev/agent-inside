# Prior work and comparison

Semantic Parsing Golf asks a narrower question than full semantic parsing:
what relations can we name correctly, with source evidence, when the parser
and its data must fit a small byte budget?

## Papers and approaches

| Approach | What transfers, and what does not |
| --- | --- |
| Finite-State Cascades and [FASTUS (Appelt et al., 1993)](https://aclanthology.org/H93-1026/) | Recognize reliable local patterns at successive stages instead of building a complete parse tree. Variant C uses explicit local states; FASTUS had broader information-extraction stages and domain templates. |
| [Shallow Parsing (Tjong Kim Sang and Buchholz, 2000)](https://aclanthology.org/W00-0726/) | Chunking finds non-overlapping local constituents without resolving a complete parse. Here the unit of evaluation is a typed, directed edge between spans, not a constituent boundary. |
| Island Parsing | Start from a recognized fragment and extend only across supported neighbors; the rest of the sentence can remain unresolved. SAIC uses local numeric and lexical anchors rather than attempting global recovery. |
| [Universal Dependencies v2](https://arxiv.org/abs/2004.10643) and [Enhanced UD](https://universaldependencies.org/u/overview/enhanced-syntax.html) | UD provides cross-language syntactic labels; Enhanced UD adds graph edges for phenomena such as coordination and control. Our graph is sparse, local, and domain-oriented, not a UD tree or a converter to enhanced syntax. |
| [UCCA (Abend and Rappoport, 2013)](https://aclanthology.org/P13-1023/) | Cross-linguistic semantic roles and scenes illustrate what a richer graph can represent. SAIC covers only selected local relations and does not recover scenes. |
| [AMR (Banarescu et al., 2013)](https://aclanthology.org/W13-2322/) | AMR maps sentence meaning into a normalized concept graph. Our edges stay attached to source spans; no concepts, coreference or abstract predicates are inferred beyond the supported rules. |
| [Minimum Description Length (Grünwald)](https://homepages.cwi.nl/~pdg/ftp/mdlintro.pdf) | MDL trades off model description length and data encoding length. Gzipped parser source and fixture accuracy give complementary costs, but this experiment does not implement an MDL objective or a coding model for residual errors. |
| Grammar Induction | Induction learns grammatical rules from examples, potentially proposing compact candidate rules. This implementation uses authored cues, not learned grammar. Any future induction should use dev data only and be judged on held-out precision and bytes. |
| [Selective Prediction / Abstention (Geifman and El-Yaniv, 2017)](https://arxiv.org/abs/1705.08500) | Report quality together with coverage instead of guessing on uncertain inputs. SAIC abstains by local structural rules, not a learned confidence threshold; sparse correct extraction is not broad accuracy. |
| Symbolic NLP | Explicit rules give deterministic behavior and local evidence. Their weakness is coverage outside the vocabulary and constructions they encode; normalization and script awareness do not make the grammar language-universal. |
| Tiny models and code golf | The MNIST example below motivates counting the complete artifact and plotting quality versus size. Its closed digit classification task, compression format and test distribution do not establish what arbitrary natural language permits. |

## Existing implementations

These projects solve different tasks. Accuracy, speed and size are not
comparable without the same task, artifact boundaries and hardware. “Not
measured” means not measured in this experiment, not zero or unavailable
from every upstream source. Licenses are those declared upstream.

| Implementation | Accuracy / task | Speed | Size | Supported languages | License | Training data dependency |
| --- | --- | --- | --- | --- | --- | --- |
| [jphilleo/mnist-golf-1000](https://github.com/jphilleo/mnist-golf-1000) | Upstream reports 99.25% on official MNIST test images, not text | Not measured | 993-byte compressed Python artifact (upstream) | Not applicable; handwritten digits | MIT | Trained on digit images; no training corpus at inference |
| [google/budoux](https://github.com/google/budoux) | Phrase boundaries for line breaking, not semantic relations | Not measured | Bundled language-specific models; not measured | Japanese, Simplified and Traditional Chinese, Thai pretrained | Apache-2.0 | Pretrained boundary scores; corpus needed to train a custom model |
| [facebook/duckling](https://github.com/facebook/duckling) | Normalizes entities such as dates and quantities; no common graph score | Not measured | Haskell code and language/dimension rules; not measured | Many locales, varying by dimension | BSD-3-Clause | Authored rules and corpora, with corpus-derived ranking; not an end-to-end neural parser |
| [microsoft/Recognizers-Text](https://github.com/microsoft/Recognizers-Text) | Recognizes and resolves typed entities; no common graph score | Not measured | Varies by language, recognizer and runtime; not measured | E.g. Chinese, English, French, Spanish, Portuguese, German and others; partial Japanese, Korean, Arabic, Swedish | MIT | Primarily authored rules, regexes and resources; no general pretrained semantic model required |
| [mosuka/litsea](https://github.com/mosuka/litsea) | Word segmentation and POS tagging; quality is model/corpus-specific | Not measured | Compact Rust implementation and per-language models; not measured | Japanese, Chinese, Korean, English and others | MIT | Bundled trained models; retraining uses a corpus |
| [unicode-rs/unicode-segmentation](https://github.com/unicode-rs/unicode-segmentation) | Implements UAX #29 grapheme, word and sentence boundaries, not semantic scoring | Not measured | Rust code and Unicode tables; not measured | Unicode input, default boundary rules | MIT OR Apache-2.0 | Unicode data, no learned corpus |
| [BurntSushi/aho-corasick](https://github.com/BurntSushi/aho-corasick) | Exact multi-pattern matching, not a semantic accuracy measure | Linear-time search in the haystack plus matches; not timed here | Automaton size depends on patterns and representation | Byte patterns including UTF-8; no language model | Unlicense OR MIT | Caller supplies patterns; no learned corpus |
| Semantic Parsing Golf, Small/SAIC | 100.0% relation precision, 77.4% recall on held-out fixtures | 166.43 µs P95 at 256 characters for Small, recorded run | 9,979 B gzipped accounted source for Small | Authored cues for 15 languages, evaluated on 6 additional languages with limited generalization | Experimental code in this repository | Authored cues; labeled fixtures used for evaluation, not model training |

Treat compact boundary detection or multi-pattern matching as potential
building blocks, not substitute semantic parsers. See the [benchmark
protocol](../README.md#benchmark-and-optimization-loop) for artifact accounting
and the [optimization log](optimization.md) for measured tradeoffs.
