---
description: How Toil UI gives a work item to an AI agent from the board, what the agent can and cannot do at each step (Plan, Implement, Verify), where its work happens, and which presses stay yours.
lead: Send a card to an agent, watch the work, answer its questions, and decide what leaves this computer.
---

# Agents on the board

In Toil UI, a manager gives a work item to an AI agent from its card on the board, watches the work as it happens, answers the agent's questions, and presses for everything that leaves this computer. Jira, Azure DevOps and GitHub stay the record of the work: Toil UI keeps no board of its own, and every change an agent wants in a tracker is a proposal a person applies.

This page is the picture. The detail of each part is in Toil UI's reference, [Assigning work to an agent](https://imagile-dev.github.io/toil/docs/ui/#assigning-work-to-an-agent).

## How the pieces fit

Five parts, each with one job:

1. **You, at the board.** A card shows the step an agent is on and one line saying what it is doing. Pressing it opens a drawer with the run as it happens, then the plan and the change, then the full transcript.
2. **Toil UI**, on this computer. It queues the runs, checks the item before a run starts, writes the agent's prompt with the tracker's text fenced off as data, keeps the plan, and holds every change until you press.
3. **The agent's own CLI** (Claude, Codex or GitHub Copilot), on the subscription you already have. It gets Toil UI's read tools, and three more for talking to you: say what it is doing, ask a question, finish with a summary.
4. **The task's folder**: a git worktree of Toil UI's own copy of the repository, on a branch named for the item. Implement and Verify run the project's commands here, inside a sandbox, and never in your checkout.
5. **toil**, underneath. Every read of a tracker and every change to one goes through it, and a change goes through its write gate: the connection must allow changes, and your press is the call's `--allow-write`.

<!-- figure: agents-pieces -->

## From the card to the pull request

Three steps take an item from an idea to a change you can review. Each is its own run, started by a person. They are **Plan**, **Implement** and **Verify**, on the screen and here.

1. **Send to agent.** From the card's menu, choose the step and the agent. Toil UI first says what it found: the item is blocked, another agent is on a related item or the same files, there is no copy of the repository yet (with the address and a Clone button where the Toil project records one), or the item is too big for one go.
2. **Plan.** The agent reads the item and the code, drafts what is missing (acceptance criteria, an estimate, a split), and writes a plan. The plan is kept where the Toil project says: in the repository, on the work item, or privately in Toil UI.
3. **Answer.** When the agent is in doubt it asks. The run stops, the card says **needs you** with the question, and your answer starts it again.
4. **Implement.** Toil UI shows what the agent can and cannot reach, and the run starts on your yes. The agent finds the plan, builds it in the task's folder, and builds and tests it with the project's own commands.
5. **Verify.** A second run checks the change against the plan and the item, runs the tests, and tries the change the way a person would. It reports; it doesn't fix.
6. **Ship.** The drawer lists the files that changed, with the change itself one press in (**Read the change**). **Commit** and **Push** are yours to press, and the pull request is a proposal you apply.

<!-- figure: agents-workflow -->

## What is on by default, and what is not

- **Plan and Investigate** only read. They work as soon as an agent is set up.
- **Implement and Verify** run the project's commands, so they are off until you turn them on for a Toil project, and each run then asks for your yes. They run only on an agent whose CLI can be held to the sandbox: see [The sandbox](https://imagile-dev.github.io/toil/docs/ui/#the-sandbox) for which, on which operating system.
- **Nothing changes in a tracker** until you apply a proposal, and nothing is committed or pushed until you press for it.

## What the sandbox does and does not do

Inside the sandbox an agent's commands can change files only in the task's folder, and cannot read toil's or Toil UI's own files, the passwords this computer keeps, the agent CLIs' sign-ins or the browsers' profiles. Codex's home folder is refused whole, but for the folder its own installer keeps the Codex program in, which Codex has to run inside its sandbox. They can read the rest of this computer, and they can use the network and local ports, because a build has to install packages and start the app. Once you start a run, what it reaches on the network is your responsibility; the screen that starts the run says so.

## Teaching the agents your project

Under a Toil project's settings, **AI agents**, you can save how the project is installed, built, tested, linted and tried out. An agent can draft that text from the repository, and nothing in the draft is used until you have read it and saved it. Without it, each run finds out from the repository's own files, and asks you when it can't tell.
