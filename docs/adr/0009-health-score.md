# 0009. A relative health score with equal weights

- Status: accepted
- Date: 2026-12-23

## Context

Version 0.3 promises a health score that people can check. Any weighting is a judgement about what matters, and absolute targets need evidence that we do not have. The source also drops events, which makes every project look slower and smaller than it is.

## Decision

- Average five parts with equal weight. The project owner chose equal weights and approved the complete formula on 23 December 2026.
- Place each part between the 10th and 90th percentile of a measured reference group, rounded and fixed in code.
- Leave out parts without enough data. Give no score below 20 merged pull requests or 3 parts.
- Show every input, and the query, next to the score.

## Consequences

- The score compares a project with its peers. It is not a grade, and the page says that a typical project scores about 50.
- The scales must be measured again when the data end moves. A test keeps the documented scales equal to those in use.
- Projects that work outside GitHub get an explanation in place of a misleading number.
