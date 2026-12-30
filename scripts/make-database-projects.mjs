// Makes a project with `rattlevel new` for each database that has a server, with the paths of bell and of the program
// rattlevel as its arguments. check-databases.sh migrates the servers with them. Exit 0 is a pass.
import { clearProjects, makeProjects, serverDatabases } from './new-projects.mjs';
import { readPathArguments } from './root-check.mjs';

const [bellPath, rattlevel] = readPathArguments('bell', 'rattlevel');

clearProjects();
await makeProjects({ bellPath, rattlevel }, serverDatabases);
