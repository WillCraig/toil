---
description: How an AI agent takes a work item from a rough idea to a code review, step by step (Refine, Plan, Implement, Verify), which presses stay yours, and how the same steps run from Toil UI or from Claude Code and Codex.
lead: Every step is a button. The agent does the reading and the writing; you answer, approve and decide what leaves this computer.
---

# Agents on the board

In Toil UI, you give a work item to an AI agent one step at a time, watch the work as it happens, answer the agent's questions, and press for everything that leaves this computer. Jira, Azure DevOps and GitHub stay the record of the work: Toil UI keeps no board of its own, and every change an agent wants in a tracker is a proposal you apply.

This page is the picture. The detail of each part is in Toil UI's reference, [Assigning work to an agent](https://imagile-dev.github.io/toil/docs/ui/#assigning-work-to-an-agent).

## One item, from idea to code review

An item goes through six steps, in two halves. Each step starts with a button: there is nothing to type and no label to remember.

**Get it ready.**

1. **Refine.** **Refine with AI agent** holds the item to your team's ticket rules, the one definition of a ready item, and finds what is missing. An item that already meets them is **Ready**, with nothing to ask. For one that needs more detail, the agent reads the item and everything around it and asks you up to five questions, each with the answer it would suggest and where that came from. Keep a suggestion, change it, or say you don't know; the agent rewrites the item as a story with acceptance criteria, and you apply the rewrite to the tracker with a press. If the item needs a person instead, **Label to refine** hands it back with the label `to-refine`.
2. **Plan.** The agent sizes the item, splits it if it is too big for one go, and writes the build plan where your Toil project keeps plans: in the repository, on the work item, or privately in Toil UI.

**Build it.**

3. **Implement.** The agent builds the plan on a branch named for the item, and runs the project's own build and tests.
4. **Verify.** A second run checks the change against each acceptance criterion, runs the tests, and tries the change the way a person would. It reports; it doesn't fix.
5. **Commit and push.** Read the change in the drawer, then press **Commit** and **Push**. Nothing leaves this computer before you do.
6. **Code review.** The pull request is a proposal you apply. Your team reviews it as usual, and a person merges it.

When the agent is in doubt at any step, it asks. The run stops, the card says **Needs you** with the question, and your answer starts it again.

<!-- figure: agents-workflow -->

## A whole backlog at once

Refine works on one item. To go through a whole backlog, press **Find items to refine** on the Backlog, or ask your coding agent to go through the backlog. The agent checks every open item against your team's ticket rules in one pass, and each comes back **Ready** or **Needs more detail**, with the rule it misses. Then you decide: label the items that need a person `to-refine` in one press, so their owners see them in the tracker, or refine them with an agent now. Nothing is labelled before you press.

<!-- figure: agents-backlog -->

## Two ways to start a step

The same steps run from two places, and give the same result from either.

- **In Toil UI**, press the step's button on a card, an item or the Backlog. You see each run on the board as it happens. Implement and Verify run in Toil UI's own copy of the code, inside a sandbox, and each run asks for your yes.
- **In Claude Code or Codex**, ask for the step in your own words: "refine PAY-107", "plan it", "implement it". With the toil skill installed (`toil skill install --allow-write`), the agent follows toil's page for that step. It works the way your coding agent always does, under its own permission controls, and it offers to work in a separate git worktree so your checkout stays as it is.

Both read the same settings from your Toil project, and both reach Jira, Azure DevOps and GitHub only through toil, so every change still needs a connection that allows changes and someone's yes.

<!-- figure: agents-doors -->

## How the pieces fit

Five parts, each with one job:

1. **You, at the board.** A card shows the step an agent is on and one line saying what it is doing. Pressing it opens a drawer with the run as it happens, then the plan and the change, then the full transcript.
2. **Toil UI**, on this computer. It queues the runs, checks the item before a run starts, writes the agent's prompt with the tracker's text fenced off as data, keeps the plan, and holds every change until you press.
3. **The agent's own CLI** (Claude, Codex or GitHub Copilot), on the subscription you already have. It gets Toil UI's read tools, and three more for talking to you: say what it is doing, ask a question, finish with a summary.
4. **The task's folder**: a git worktree of Toil UI's own copy of the repository, on a branch named for the item. Implement and Verify run the project's commands here, inside a sandbox, and never in your checkout.
5. **toil**, underneath. Every read of a tracker and every change to one goes through it, and a change goes through its write gate: the connection must allow changes, and your press is the call's `--allow-write`.

<!-- figure: agents-pieces -->

## Where your choices live

What your team agrees on lives in the Toil project, so Toil UI and your coding agent follow the same choices: the ticket rules, the project instructions (how to build, test and try out the code), how items are refined and whether Refine goes on to plan, where plans are kept, and the label that hands an item back. Check the Toil project into a repository and your whole team shares them; a coding agent takes its project instructions as instructions, the way it takes the repository's own notes for agents. Only a person saves them, in Toil UI's settings or at a terminal.

What only Toil UI's own runs need stays in Toil UI: whether Implement and Verify may run here, and which agent each Toil project uses. What toil may reach, whether each connection allows changes, and the passwords for it stay in your own connections, never in a Toil project.

<!-- figure: agents-settings -->

## What is on by default, and what is not

- **Refine, Plan and Investigate** only read, and propose. They work as soon as an agent is set up.
- **Implement and Verify** in Toil UI run the project's commands, so they are off until you turn them on for a Toil project, and each run then asks for your yes. They run only on an agent whose CLI can be held to the sandbox: see [The sandbox](https://imagile-dev.github.io/toil/docs/ui/#the-sandbox) for which, on which operating system.
- **Nothing changes in a tracker** until you apply a proposal, and nothing is committed or pushed until you press for it.

## What the sandbox does and does not do

Inside the sandbox an agent's commands can change files only in the task's folder, and cannot read toil's or Toil UI's own files, the passwords this computer keeps, the agent CLIs' sign-ins or the browsers' profiles. Codex's home folder is refused whole, but for the folder its own installer keeps the Codex program in, which Codex has to run inside its sandbox. They can read the rest of this computer, and they can use the network and local ports, because a build has to install packages and start the app. Once you start a run, what it reaches on the network is your responsibility; the screen that starts the run says so.

A coding agent you start yourself doesn't run in Toil UI's sandbox: it runs under the permission controls you already use with it.

## Teaching the agents your project

Under a Toil project's settings, **AI agents**, you can save how the project is installed, built, tested, linted and tried out, and how its items should be refined. An agent can draft the project instructions from the repository, and nothing in the draft is used until a person has read it and saved it. Without them, each run finds out from the repository's own files, and asks you when it can't tell.
