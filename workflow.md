# How the project is built with Grok Bot

Christophe directs the Cuisine project. He decides what is built, tests the result, and controls what is committed and pushed.

## Specialized roles

The work is split across specialized Grok Bot roles rather than one general assistant:

- a project lead, who also prepares integration;
- a front-end coder, for the public pages;
- a back-end coder, for server logic and administration pages;
- a database agent;
- a tester, who checks the result on a local integration install.

The two coders review each other's work before a commit is prepared. Christophe remains the final reviewer.

## Local test environments

Development and checks use isolated local WordPress and MySQL installs, separate from the private GitHub repositories. A reservation note records which install is in use, so two pieces of work do not overwrite each other. That note stays local and is not part of this showcase.

## Working rules

- Only work that Christophe has asked for is started.
- Reports stay short and go to the direct lead, to limit unnecessary back-and-forth.
- Shared project notes and code search are used instead of rereading the whole theme or a database dump.
- Documentation that belongs with the code is versioned in the private repositories.

## Human decision

No release is treated as accepted until Christophe has validated it. He tests the change and controls the push to GitHub. Disagreements between agents are settled by him.
