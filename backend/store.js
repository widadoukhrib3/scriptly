const fs = require('node:fs');
const path = require('node:path');

const FILE = path.resolve(process.env.SCRIPTLY_DATA_FILE || path.join(__dirname, '../data/scriptly.json'));

const chapterTemplates = {
  beginner: [
    ['Values and variables', ['Values, types, and expressions','Declaring variables with const and let','Operators and type conversion']],
    ['Decisions and repetition', ['Comparisons and truthy values','Conditional branches','Loops and iteration']],
    ['Functions and collections', ['Function inputs and return values','Arrays and array methods','Objects and nested data']]
  ],
  intermediate: [
    ['The browser document', ['Selecting and updating elements','DOM structure and attributes','Forms and validation']],
    ['Events and interface state', ['Event listeners and event objects','Delegation and propagation','Managing interface state']],
    ['Browser storage and APIs', ['Local storage safely','Working with JSON','Browser APIs and permissions']]
  ],
  advanced: [
    ['Asynchronous JavaScript', ['Promises and lifecycle','async and await','Errors and retries']],
    ['Data and architecture', ['Fetch and HTTP responses','Modules and boundaries','Caching and data flow']],
    ['Testing and shipping', ['Unit testing fundamentals','Debugging and performance','Deploying a small application']]
  ]
};
const quizBank = {
  beginner: [
    [
      ['What does `const` prevent?', ['Reassigning the variable binding','Changing every object property','Using the value in a function','Logging the value'], 0, 'const prevents reassignment of the binding; referenced objects can still be mutated.'],
      ['Which declaration is best when a binding must change?', ['const','let','class','import'], 1, 'Use let when the binding needs reassignment.'],
      ['What does `typeof 42` return?', ['number','integer','42','undefined'], 0, 'JavaScript reports numeric values with the type string "number".']
    ],
    [
      ['Which operator checks equality without type conversion?', ['==','===','=','!='], 1, 'Strict equality (===) compares without converting operand types.'],
      ['Which structure runs a block only when a condition is true?', ['if','for','return','import'], 0, 'An if statement conditionally runs its block.'],
      ['What is a common use for a loop?', ['Repeat work over items','Declare a constant','Import a module','Convert a string to a function'], 0, 'Loops repeat a block, often while iterating over a collection.']
    ],
    [
      ['What does a `return` statement do in a function?', ['Sends a value back to the caller','Prints a value automatically','Repeats the function','Changes every global variable'], 0, 'return provides the function result to its caller.'],
      ['Which array method creates a transformed array?', ['map','push','pop','findIndex'], 0, 'map returns a new array containing each callback result.'],
      ['How do you read the `name` property from `user`?', ['user.name','user->name','user(name)','name.user'], 0, 'Dot notation reads an object property.']
    ]
  ],
  intermediate: [
    [
      ['Which method selects the first matching element?', ['document.querySelector','document.getAll','document.createElement','document.matchesAll'], 0, 'querySelector returns the first element matching a CSS selector.'],
      ['Which property writes plain text into an element?', ['textContent','innerCode','outerTextHTML','nodeValueHTML'], 0, 'textContent sets text without parsing it as HTML.'],
      ['What should form code call to stop a normal page reload?', ['event.preventDefault()','event.stopPage()','form.pause()','window.halt()'], 0, 'preventDefault cancels the browser default form submission.']
    ],
    [
      ['Which method registers an event handler?', ['addEventListener','setEvent','listenFor','onEvent'], 0, 'addEventListener attaches a handler for a named event.'],
      ['Where can delegated click handling be attached?', ['A shared ancestor','Only the clicked child','The CSS file','A JSON value'], 0, 'A shared ancestor can handle bubbled events from descendants.'],
      ['What should UI state represent?', ['The data that determines the current interface','Only the page color','A browser password','A list of event names'], 0, 'UI state is the data used to decide what the user sees.']
    ],
    [
      ['What should be used to store an object in localStorage?', ['JSON.stringify','String.parse','Object.toLocal','JSON.encodeStorage'], 0, 'localStorage stores strings, so serialize objects with JSON.stringify.'],
      ['What should you do with JSON read from storage?', ['Parse and validate it','Run it as JavaScript','Assume it always exists','Use it as HTML'], 0, 'Stored data may be missing or malformed; parse and validate it.'],
      ['What is a safe default for a browser permission?', ['Ask only when the feature needs it','Request all permissions on page load','Assume it is granted','Store the permission in localStorage'], 0, 'Request a permission only when the user invokes the related feature.']
    ]
  ],
  advanced: [
    [
      ['What happens when an awaited promise rejects?', ['The rejection throws at the await point','It becomes undefined','The function stops existing','It retries automatically'], 0, 'A rejected promise throws at await and can be handled with try/catch.'],
      ['Where should expected async failures be handled?', ['A catch handler or try/catch','A CSS selector','A variable name','A setTimeout only'], 0, 'Handle expected failures with catch or try/catch.'],
      ['What does `await` do inside an async function?', ['Waits for a promise result','Blocks the entire browser process','Converts a promise to a callback','Starts a new thread'], 0, 'await pauses that async function until its promise settles.']
    ],
    [
      ['What should a fetch client check before using response data?', ['Whether response.ok is true','Whether the URL has a hash','Whether a CSS class exists','Whether JSON has whitespace'], 0, 'fetch resolves for HTTP error statuses, so check response.ok.'],
      ['Why split code into modules?', ['To give code clear responsibilities and exports','To make every value global','To skip error handling','To avoid naming functions'], 0, 'Modules create clearer boundaries and explicit imports/exports.'],
      ['What should a cache include to stay correct?', ['A clear freshness or invalidation rule','An unlimited lifetime','Only a random key','No relationship to the data'], 0, 'Caches need a defined freshness or invalidation strategy.']
    ],
    [
      ['What does a unit test focus on?', ['A small unit of behavior','The entire internet connection','Only visual colors','A production database backup'], 0, 'A unit test checks a small piece of behavior in isolation.'],
      ['What is a useful first performance step?', ['Measure before optimizing','Rewrite everything','Remove all tests','Add more timers'], 0, 'Measure to find the actual bottleneck before optimizing.'],
      ['What is important before deployment?', ['Verify configuration and production build','Commit private keys','Disable all error handling','Use localhost links'], 0, 'Check configuration, secrets, and the production build before release.']
    ]
  ]
};
const lessonMaterial = {
  beginner: [
    [
      { body: 'JavaScript values include numbers, strings, booleans, null, and undefined. Expressions combine values into a result. Use typeof as a first inspection tool, while remembering that arrays and null have historical quirks.', example: "const price = 12;\nconst label = 'book';\nconsole.log(typeof price, typeof label);", exercise: 'Add a boolean named isAvailable and log its type.' },
      { body: 'Use const when a binding should not be reassigned and let when its value must change. Block scope keeps temporary variables inside the braces where they are needed.', example: "const learner = 'Mina';\nlet lessonsDone = 0;\nlessonsDone += 1;\nconsole.log(learner, lessonsDone);", exercise: 'Create a const course name and increment a let counter twice.' },
      { body: 'Arithmetic, comparison, and logical operators form expressions. Convert user input deliberately because input values often arrive as strings.', example: "const input = '18';\nconst amount = Number(input);\nconsole.log(amount + 2, amount > 10);", exercise: 'Convert a string containing a number and calculate a 10 percent increase.' }
    ],
    [
      { body: 'Strict comparisons avoid surprising type coercion. Combine conditions with &&, ||, and !, then make the intended truth table explicit.', example: "const score = 84;\nconsole.log(score >= 70 && score <= 100);", exercise: 'Check whether a score is a passing value between zero and one hundred.' },
      { body: 'if, else if, and else select one path. Keep each condition readable and order ranges so edge cases are handled once.', example: "const score = 84;\nif (score >= 90) console.log('A');\nelse if (score >= 70) console.log('Pass');\nelse console.log('Retry');", exercise: 'Add a distinct message for scores below 50.' },
      { body: 'Loops repeat work. Use for...of to read each value in an iterable, and track a clear accumulator when computing a result.', example: "const scores = [70, 84, 92];\nlet total = 0;\nfor (const score of scores) total += score;\nconsole.log(total / scores.length);", exercise: 'Count how many values in an array are greater than 80.' }
    ],
    [
      { body: 'Functions name a unit of behavior. Parameters receive inputs; return sends a result back. Returning differs from logging because callers can reuse the returned value.', example: "function addTax(price, rate) {\n  return price * (1 + rate);\n}\nconsole.log(addTax(20, 0.1));", exercise: 'Write a function that converts minutes to seconds and returns the result.' },
      { body: 'Arrays hold ordered values. map transforms each item, filter keeps matching items, and find returns the first match. These methods produce predictable results without manual index bookkeeping.', example: "const prices = [10, 15, 20];\nconst withTax = prices.map(price => price * 1.1);\nconsole.log(withTax);", exercise: 'Use filter to keep only prices over 12.' },
      { body: 'Objects associate named properties with values. Read and update properties with dot or bracket notation, and use destructuring when several fields are needed.', example: "const learner = { name: 'Mina', level: 'beginner' };\nconst { name, level } = learner;\nconsole.log(name, level);", exercise: 'Add a completedLessons property and update it after finishing a lesson.' }
    ]
  ],
  intermediate: [
    [
      { body: 'The DOM represents a page as nodes. querySelector finds the first matching element; querySelectorAll returns a list. Check for missing elements before changing them.', example: "const heading = document.querySelector('h1');\nif (heading) console.log(heading.textContent);", exercise: 'Select an element with class status and update its text.' },
      { body: 'Use textContent for plain text and classList for visual state. Avoid inserting untrusted strings as HTML.', example: "const status = document.querySelector('.status');\nstatus.textContent = 'Ready';\nstatus.classList.add('is-ready');", exercise: 'Toggle an is-complete class when a task is done.' },
      { body: 'Attributes configure elements, while properties expose live state. Forms need labels and should validate input before updating the interface.', example: "const form = document.querySelector('form');\nconst field = form?.elements.namedItem('email');\nconsole.log(field?.value);", exercise: 'Read a named field and show a message when it is empty.' }
    ],
    [
      { body: 'addEventListener attaches behavior without embedding code in markup. The event object tells you what happened and which element initiated it.', example: "document.querySelector('button')?.addEventListener('click', event => {\n  console.log(event.type);\n});", exercise: 'Listen for a button click and increment a counter.' },
      { body: 'Bubbling lets an event travel from a child to its ancestors. Delegation uses one parent listener to handle many current or future child elements.', example: "document.querySelector('ul')?.addEventListener('click', event => {\n  if (event.target.matches('button.remove')) event.target.closest('li')?.remove();\n});", exercise: 'Delegate clicks from a list and identify which item was selected.' },
      { body: 'Interface state is the source of truth for what the page displays. Update state first, then render from it to avoid contradictory visual states.', example: "let isOpen = false;\nfunction toggle() { isOpen = !isOpen; console.log(isOpen ? 'Open' : 'Closed'); }", exercise: 'Track a selected tab and render a message for the active tab.' }
    ],
    [
      { body: 'localStorage stores strings across reloads. Treat stored values as optional, and use a try/catch when parsing data that may be malformed.', example: "const saved = localStorage.getItem('theme');\nconsole.log(saved ?? 'system');", exercise: 'Save a theme choice and read it when the page loads.' },
      { body: 'JSON.stringify serializes data and JSON.parse reads it back. Validate the parsed shape before relying on its properties.', example: "const raw = JSON.stringify({ theme: 'dark' });\nconst parsed = JSON.parse(raw);\nconsole.log(parsed.theme);", exercise: 'Safely parse a saved array and fall back to an empty array if invalid.' },
      { body: 'Browser APIs can request sensitive capabilities. Ask only when the feature needs permission and explain why the user should allow it.', example: "if ('geolocation' in navigator) {\n  console.log('Location API is available');\n}", exercise: 'Check for an API before calling it and handle a denied permission.' }
    ]
  ],
  advanced: [
    [
      { body: 'A Promise represents work that may finish later. then handles fulfillment and catch handles rejection; returning values from handlers builds a chain.', example: "Promise.resolve(4)\n  .then(value => value * 2)\n  .then(console.log)\n  .catch(console.error);", exercise: 'Chain two transformations and add a catch handler.' },
      { body: 'async functions return promises. await makes promise-based code read sequentially while allowing other work to continue on the event loop.', example: "async function loadNumber() {\n  const value = await Promise.resolve(42);\n  return value;\n}\nloadNumber().then(console.log);", exercise: 'Await two promises in order and return their sum.' },
      { body: 'Failures can happen at any asynchronous step. Catch expected errors near the action and show a useful recovery path instead of hiding the failure.', example: "async function safeLoad() {\n  try { return await Promise.reject(new Error('offline')); }\n  catch (error) { return `Fallback: ${error.message}`; }\n}\nsafeLoad().then(console.log);", exercise: 'Handle a failed request and return a useful fallback value.' }
    ],
    [
      { body: 'fetch resolves with a Response even for many HTTP error statuses. Check response.ok before parsing or trusting its body.', example: "async function getData(url) {\n  const response = await fetch(url);\n  if (!response.ok) throw new Error(`HTTP ${response.status}`);\n  return response.json();\n}", exercise: 'Add a timeout or cancellation path to a fetch request.' },
      { body: 'Modules make dependencies explicit. Export a small interface and keep implementation details private so each unit has one clear responsibility. In a real project, export and import declarations live in separate module files.', example: "const mathModule = (() => {\n  const double = value => value * 2;\n  return { double };\n})();\nconsole.log(mathModule.double(5));", exercise: 'Split a formatter into its own module and import it.' },
      { body: 'Caching avoids repeated work but can show stale data. Define a freshness window and invalidate the cache when its source changes.', example: "const cache = new Map();\nfunction remember(key, value) { cache.set(key, { value, savedAt: Date.now() }); }", exercise: 'Add a freshness check before returning a cached entry.' }
    ],
    [
      { body: 'Unit tests check one behavior at a time with known inputs and expected outputs. Good tests make edge cases visible and failures easy to localize.', example: "function double(value) { return value * 2; }\nconsole.assert(double(4) === 8, 'double should multiply by two');", exercise: 'Test both a normal input and an edge case.' },
      { body: 'Measure performance before optimizing. Browser profiling tools identify slow rendering, repeated work, and memory growth more reliably than guessing.', example: "console.time('transform');\nconst result = Array.from({ length: 1000 }, (_, i) => i * 2);\nconsole.timeEnd('transform');", exercise: 'Compare two implementations with the same input and measure them.' },
      { body: 'A reliable release has reproducible builds, correct environment settings, and no secrets committed to source control. Verify the deployed behavior after release. Browser builds receive public configuration; private secrets must stay on the server.', example: "const publicConfig = { apiBaseUrl: location.origin };\nif (!publicConfig.apiBaseUrl) throw new Error('API_BASE_URL is required');\nconsole.log('Using API at', publicConfig.apiBaseUrl);", exercise: 'List the environment values the application needs and validate them at startup.' }
    ]
  ]
};

// The course path is intentionally organized as six teachable chapters per
// level. These later chapters extend the original IDs without changing them,
// so existing learner progress remains valid.
const extendedCurriculum = {
  beginner: [
    ['Strings, numbers, and dates', ['Working with strings','Numbers and rounding','Dates and time']],
    ['Scope and function patterns', ['Scope and closures','Callbacks and callbacks in practice','Default and rest parameters']],
    ['Sets, maps, and debugging', ['Set and Map collections','Errors and debugging','Build a command-line style app']]
  ],
  intermediate: [
    ['DOM components and accessibility', ['Create and remove DOM nodes','Accessible interactive controls','Render lists from data']],
    ['Forms and browser events', ['Form submission and validation','Keyboard and pointer events','Event propagation in practice']],
    ['Network requests and resilience', ['Fetch JSON from an API','Loading, empty, and error states','Abort slow requests']]
  ],
  advanced: [
    ['Concurrency and async patterns', ['Promise.all and concurrency','Race conditions and cancellation','Retry and backoff policies']],
    ['Modern JavaScript architecture', ['Classes and composition','Iterators and generators','Functional composition']],
    ['Security, quality, and delivery', ['Input safety and injection','Test boundaries and edge cases','Build and deploy a complete app']]
  ]
};
const extendedLessons = {
  beginner: [
    [
      { body: 'Strings are immutable sequences of text. Template literals make interpolation readable, while methods such as trim, includes, and slice return new strings. Normalize input at the boundary, but preserve the original value if the user may need it.', example: "const rawName = '  Ada Lovelace  ';\nconst name = rawName.trim();\nconsole.log(`Welcome, ${name}!`);\nconsole.log(name.includes('Ada'));", exercise: 'Normalize a user-entered city name, then create a greeting with a template literal.', objective: 'Clean and combine text safely.', walkthrough: 'trim() removes surrounding whitespace. The template literal evaluates the name expression without string concatenation.', expected: 'Welcome, Ada Lovelace! then true' },
      { body: 'JavaScript has one Number type for integers and decimals. Floating-point representation can produce tiny precision errors, so money should be rounded deliberately. Number.isNaN is more reliable than comparing a value with NaN.', example: "const subtotal = 19.99;\nconst taxRate = 0.08;\nconst total = Math.round((subtotal * (1 + taxRate)) * 100) / 100;\nconsole.log(total);", exercise: 'Calculate a 7.5% tip on 24.50 and round the final amount to two decimal places.', objective: 'Calculate with numbers and control rounding.', walkthrough: 'Multiply by 1 + rate, scale to cents, round, then divide back to dollars.', expected: '21.59' },
      { body: 'Date stores a moment in time as milliseconds from the Unix epoch. Month indexes start at zero in the multi-argument constructor. Prefer ISO strings for interchange and use Intl.DateTimeFormat for locale-aware display.', example: "const due = new Date('2026-12-01T12:00:00Z');\nconst label = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' }).format(due);\nconsole.log(label);", exercise: 'Create a Date from an ISO timestamp and format it as a readable date.', objective: 'Create and display dates intentionally.', walkthrough: 'ISO timestamps avoid ambiguous local formats. Intl formats a date for people instead of exposing an implementation string.', expected: 'Dec 1, 2026' }
    ],
    [
      { body: 'A variable is available only in its scope. A closure happens when a function retains access to variables from where it was created. This makes private state possible, but also means captured values live as long as the function is reachable.', example: "function makeCounter() {\n  let count = 0;\n  return () => ++count;\n}\nconst next = makeCounter();\nconsole.log(next(), next());", exercise: 'Create a makeMultiplier function that remembers a factor and returns a function which multiplies inputs by it.', objective: 'Explain lexical scope and use closure-backed state.', walkthrough: 'makeCounter returns an inner function. That function still references count after makeCounter has finished.', expected: '1 2' },
      { body: 'A callback is a function passed to another function so it can run later or at a chosen point. Callbacks are common in array methods and browser events. Keep callbacks small and pass data explicitly to make behavior easier to follow.', example: "function transform(value, callback) {\n  return callback(value);\n}\nconst result = transform('scriptly', text => text.toUpperCase());\nconsole.log(result);", exercise: 'Write a function that accepts a price and callback, then use the callback to apply a discount.', objective: 'Pass functions as values and reason about when they run.', walkthrough: 'The callback is received like any other value and invoked with the input. The caller chooses the behavior.', expected: 'SCRIPTLY' },
      { body: 'Default parameters provide a value only when an argument is omitted or undefined. Rest parameters gather remaining arguments into a real array. These tools make small APIs flexible while preserving clear function signatures.', example: "function totalWithTax(rate = 0.1, ...prices) {\n  return prices.reduce((sum, price) => sum + price * (1 + rate), 0);\n}\nconsole.log(totalWithTax(undefined, 10, 20));", exercise: 'Make a function that accepts an optional greeting and any number of names, returning one joined message.', objective: 'Use defaults and rest parameters to design flexible functions.', walkthrough: 'The missing rate uses 0.1. All following arguments are collected in prices, then reduce accumulates a total.', expected: '33' }
    ],
    [
      { body: 'Set stores unique values and is useful for membership checks. Map stores key-value pairs and allows keys of any type. Choose a collection based on the operation you need rather than forcing every problem into an array or plain object.', example: "const completed = new Set(['intro', 'variables']);\ncompleted.add('intro');\nconst points = new Map([['intro', 10]]);\nconsole.log(completed.size, points.get('intro'));", exercise: 'Remove duplicate tags from an array with Set and count the unique tags.', objective: 'Choose Set or Map for collection tasks.', walkthrough: 'Adding the same Set value twice has no effect. Map.get retrieves the value for its key.', expected: '2 10' },
      { body: 'Errors are values with a message and stack. Throw errors when a function cannot meet its contract, and catch them where the program can recover or explain what happened. Debug by reproducing the issue and inspecting the smallest relevant state.', example: "function parseAge(value) {\n  const age = Number(value);\n  if (!Number.isInteger(age) || age < 0) throw new Error('Enter a non-negative whole number');\n  return age;\n}\ntry { console.log(parseAge('x')); } catch (error) { console.log(error.message); }", exercise: 'Validate a quantity as a positive integer and display a useful message for invalid input.', objective: 'Throw, catch, and inspect meaningful errors.', walkthrough: 'The function enforces its input contract. The caller catches the error and chooses a user-facing recovery.', expected: 'Enter a non-negative whole number' },
      { body: 'Combine functions, arrays, objects, and validation into a small application. Separate input normalization, business rules, and output formatting. This simple separation makes each piece easier to understand and test.', example: "const cart = [{ name: 'Book', price: 12 }, { name: 'Pen', price: 3 }];\nfunction cartTotal(items) {\n  return items.reduce((sum, item) => sum + item.price, 0);\n}\nconsole.log(`Cart total: $${cartTotal(cart).toFixed(2)}`);", exercise: 'Build a small shopping-cart summary that counts items and calculates the total.', objective: 'Combine core language features in a complete program.', walkthrough: 'Each cart item is structured data. reduce computes one total; toFixed formats it for display.', expected: 'Cart total: $15.00' }
    ]
  ],
  intermediate: [
    [
      { body: 'Create elements with document.createElement and set plain text with textContent. Append them to a known container and remove them with remove(). Avoid building HTML strings from untrusted user input.', example: "const item = document.createElement('li');\nitem.textContent = 'Read the chapter';\ndocument.querySelector('ul')?.append(item);", exercise: 'Create a status message node and append it to a container without using innerHTML.', objective: 'Create and update DOM nodes safely.', walkthrough: 'The browser creates a real node. textContent inserts it as text, then append places it in the document.', expected: 'A list item appears as plain text.' },
      { body: 'Accessible controls communicate purpose and state to assistive technology. Use native buttons, visible labels, and aria-expanded only when you keep it synchronized with the actual state. Keyboard users should be able to operate every action.', example: "const button = document.querySelector('button');\nbutton?.addEventListener('click', () => {\n  const expanded = button.getAttribute('aria-expanded') === 'true';\n  button.setAttribute('aria-expanded', String(!expanded));\n});", exercise: 'Build an expand/collapse button using a native button and synchronized aria-expanded state.', objective: 'Keep control semantics and accessible state aligned.', walkthrough: 'Read the current boolean state, invert it, and write the new state back as the attribute string.', expected: 'The control exposes its current expanded state.' },
      { body: 'Render a list by mapping data to nodes, then replace the previous children in one operation. Stable IDs help preserve identity when lists change. An empty state is part of the interface, not an exceptional afterthought.', example: "const tasks = [{ id: 1, title: 'Practice arrays' }];\nconst list = document.querySelector('ul');\nfor (const task of tasks) {\n  const item = document.createElement('li');\n  item.dataset.id = task.id; item.textContent = task.title; list?.append(item);\n}", exercise: 'Render a collection of course chapters and show a helpful message when the collection is empty.', objective: 'Translate data into a safe, understandable DOM list.', walkthrough: 'The loop creates one list item per record and stores its stable ID in data-id.', expected: 'Each chapter is represented by one list item.' }
    ],
    [
      { body: 'Listen for submit on the form, prevent the default navigation when handling it in JavaScript, and read values from FormData. Use built-in constraints such as required, type=email, and min before adding custom checks.', example: "const form = document.querySelector('form');\nform?.addEventListener('submit', event => {\n  event.preventDefault();\n  const values = new FormData(form);\n  console.log(values.get('email'));\n});", exercise: 'Validate an email and a required display name, then report the first useful error.', objective: 'Handle form submission using native validation and FormData.', walkthrough: 'The submit event is the form-level action. FormData maps named controls to values without manual selectors.', expected: 'The email field value is read after valid submission.' },
      { body: 'Pointer and keyboard events have different interaction details. Native controls already support keyboard activation. For custom behavior, handle relevant keys deliberately and avoid relying on hover or pointer alone.', example: "document.querySelector('button')?.addEventListener('keydown', event => {\n  if (event.key === 'Escape') console.log('Close the dialog');\n});", exercise: 'Make a dialog close on Escape and return focus to the button that opened it.', objective: 'Design keyboard interactions as first-class behavior.', walkthrough: 'The keydown event includes the key name. The dialog should also restore focus so keyboard navigation remains coherent.', expected: 'Escape closes the dialog and focus returns to its trigger.' },
      { body: 'Events bubble from the originating element through its ancestors. event.target identifies the origin; event.currentTarget is the element whose listener is running. Use closest() and boundary checks when delegating actions.', example: "document.querySelector('.task-list')?.addEventListener('click', event => {\n  const button = event.target.closest('[data-action=remove]');\n  if (!button || !event.currentTarget.contains(button)) return;\n  button.closest('li')?.remove();\n});", exercise: 'Delegate complete and delete actions from one list listener and avoid acting on unrelated clicks.', objective: 'Use propagation safely for dynamic interfaces.', walkthrough: 'closest finds a matching action even when an icon inside the button was clicked. contains enforces the listener boundary.', expected: 'Only clicks inside a matching action are handled.' }
    ],
    [
      { body: 'fetch returns a promise for a Response. Check response.ok because HTTP 404 and 500 responses still fulfill the fetch promise. Parse JSON only after confirming success and handle network and parse failures.', example: "async function loadCourses() {\n  const response = await fetch('/api/courses');\n  if (!response.ok) throw new Error(`Request failed: ${response.status}`);\n  return response.json();\n}", exercise: 'Fetch a JSON resource, check the status, and display a useful message if the request fails.', objective: 'Distinguish transport errors from HTTP errors.', walkthrough: 'The explicit response.ok check converts a failed HTTP status into a rejection your UI can handle.', expected: 'The function returns parsed data only for a successful response.' },
      { body: 'A responsive request UI has loading, success, empty, and error states. Disable duplicate submissions while a request is active and show recovery actions when possible. This makes network behavior understandable instead of appearing frozen.', example: "async function refresh() {\n  const status = document.querySelector('.status');\n  status.textContent = 'Loading…';\n  try { const response = await fetch('/api/items'); if (!response.ok) throw new Error('Could not load items');\n    const items = await response.json(); status.textContent = items.length ? `${items.length} items ready` : 'No items yet';\n  } catch (error) { status.textContent = `${error.message}. Try again.`; }\n}", exercise: 'Add loading, empty, success, and retry states to a small data panel.', objective: 'Represent asynchronous states clearly in the UI.', walkthrough: 'Set loading before awaiting. Branch on the returned data and catch failures to present an actionable message.', expected: 'The status is never left blank during loading or failure.' },
      { body: 'AbortController cancels a fetch when the user changes their mind or navigates away. Cancellation is different from failure and should not be shown as a scary error. Always clear timers and listeners when their work is finished.', example: "const controller = new AbortController();\nconst response = await fetch('/api/search?q=js', { signal: controller.signal });\n// Call controller.abort() when the search is replaced.", exercise: 'Cancel a previous search request when a new query is submitted.', objective: 'Cancel obsolete work and avoid stale UI responses.', walkthrough: 'The signal connects the request to a controller. Aborting rejects the fetch, so handle AbortError separately.', expected: 'Only the latest search result should update the interface.' }
    ]
  ],
  advanced: [
    [
      { body: 'Independent promises can run concurrently with Promise.all, which rejects when any member rejects. Use allSettled when each result should be reported independently. Concurrency improves latency when tasks do not depend on one another.', example: "const [profile, courses] = await Promise.all([\n  fetch('/api/me').then(r => r.json()),\n  fetch('/api/courses').then(r => r.json())\n]);\nconsole.log(profile.user, courses.courses.length);", exercise: 'Load a profile and course catalog concurrently, then render only after both are ready.', objective: 'Choose Promise.all or allSettled based on failure requirements.', walkthrough: 'Both fetches start before awaiting. Promise.all resolves to values in input order once every promise succeeds.', expected: 'The profile and catalog load concurrently.' },
      { body: 'A race condition occurs when the result of older work arrives after newer work and overwrites it. Cancellation helps, but a request sequence ID is another reliable guard. Decide which result is still current before updating state.', example: "let latestRequest = 0;\nasync function search(query) {\n  const requestId = ++latestRequest;\n  const result = await fetch(`/api/search?q=${encodeURIComponent(query)}`).then(r => r.json());\n  if (requestId !== latestRequest) return;\n  console.log(result);\n}", exercise: 'Prevent a slow old search response from replacing a newer result.', objective: 'Identify and prevent stale asynchronous updates.', walkthrough: 'Every search advances the sequence. Only the last issued request has the current ID and may render.', expected: 'An earlier response is ignored after a later request starts.' },
      { body: 'Retries help with temporary failures but can amplify load. Retry only safe operations, cap attempts, add exponential backoff with jitter, and respect cancellation. Do not retry validation errors or every HTTP status indiscriminately.', example: "const delay = ms => new Promise(resolve => setTimeout(resolve, ms));\nasync function retryRead(read, attempts = 3) {\n  for (let i = 0; ; i++) {\n    try { return await read(); }\n    catch (error) { if (i + 1 >= attempts) throw error; await delay(200 * 2 ** i); }\n  }\n}", exercise: 'Add a maximum retry count and a backoff delay to a read-only request.', objective: 'Apply bounded retries only where they are safe.', walkthrough: 'The final failure is rethrown. Delay grows between attempts, preventing immediate repeated pressure.', expected: 'The operation stops after the configured attempt limit.' }
    ],
    [
      { body: 'Classes provide syntax for constructor functions and prototypes, but composition is often simpler for behavior that does not need inheritance. Keep object responsibilities narrow and avoid deep inheritance trees.', example: "class Timer {\n  constructor(now = () => Date.now()) { this.now = now; this.startedAt = this.now(); }\n  elapsed() { return this.now() - this.startedAt; }\n}\nconst timer = new Timer();\nconsole.log(timer.elapsed() >= 0);", exercise: 'Model a task with a small class, then extract one independent behavior as a composed helper.', objective: 'Choose class or composition based on the behavior model.', walkthrough: 'The injected clock makes the timer easier to test. The instance method operates on the state established by the constructor.', expected: 'true' },
      { body: 'An iterator produces values on demand through next(). Generators provide a readable way to define iterators and pause with yield. Lazy production is useful for streams or large sequences, but should not obscure simple array operations.', example: "function* ids() {\n  let id = 1;\n  while (id <= 3) yield id++;\n}\nconsole.log([...ids()]);", exercise: 'Create a generator that yields three lesson labels in order.', objective: 'Understand lazy iteration and generator suspension.', walkthrough: 'Each yield returns one value and pauses. The for-of loop or spread operator requests subsequent values.', expected: '[1, 2, 3]' },
      { body: 'Functional composition builds a larger transformation from small functions. Keep transformations pure where practical: the same input should produce the same output without changing shared state. Name intermediate steps when a chain becomes difficult to scan.', example: "const trim = text => text.trim();\nconst slug = text => text.toLowerCase().replaceAll(' ', '-');\nconst makeSlug = text => slug(trim(text));\nconsole.log(makeSlug('  JavaScript Guide  '));", exercise: 'Compose normalization and formatting helpers to create a safe identifier from a title.', objective: 'Build reusable transformations with explicit inputs and outputs.', walkthrough: 'The outer operation feeds the result of trim into slug. Each helper can be inspected and tested alone.', expected: 'javascript-guide' }
    ],
    [
      { body: 'Cross-site scripting can happen when untrusted input is interpreted as HTML or code. Prefer textContent, validate server-side, and use context-aware escaping. Client-side checks improve usability but do not replace server validation.', example: "const userProvidedText = '<img src=x onerror=alert(1)>';\nconst message = document.createElement('p');\nmessage.textContent = userProvidedText;\nconsole.log(message.textContent);", exercise: 'Render a user comment as plain text and explain why assigning it to innerHTML is unsafe.', objective: 'Recognize and avoid common injection paths.', walkthrough: 'textContent creates text, so markup characters remain characters rather than becoming executable elements.', expected: 'User content displays literally and cannot create an HTML element.' },
      { body: 'Test behavior at boundaries: empty collections, invalid input, rejected requests, and exact threshold values. A good test describes observable behavior and avoids coupling to implementation details. Use deterministic dependencies such as an injected clock.', example: "function percent(done, total) {\n  if (total <= 0) return 0;\n  return Math.round(done / total * 100);\n}\nconsole.assert(percent(0, 0) === 0);\nconsole.assert(percent(1, 4) === 25);", exercise: 'Write boundary checks for an empty input, minimum, maximum, and invalid value.', objective: 'Design tests around contracts and important boundaries.', walkthrough: 'The guards define behavior for edge cases before the normal calculation. Assertions make the contract visible.', expected: 'Both assertions pass.' },
      { body: 'A complete release has a clear user journey, responsive layout, accessible controls, useful failure states, and a reproducible deployment. Keep secrets out of frontend code, verify environment configuration, and inspect the live application after publishing.', example: "const config = { apiBaseUrl: location.origin };\nconst required = ['apiBaseUrl'];\nfor (const key of required) {\n  if (!config[key]) throw new Error(`Missing configuration: ${key}`);\n}\nconsole.log('Configuration ready');", exercise: 'Prepare a release checklist for your app and verify required configuration without printing secret values.', objective: 'Ship a reliable app with safe configuration and a verified user experience.', walkthrough: 'Validate required configuration early. A clear error names what is missing without revealing credentials.', expected: 'Configuration is checked before the app starts.' }
    ]
  ]
};
const extendedQuizzes = {
  beginner: [
    [['What does trim() return?', ['A new string without surrounding whitespace','The original input array','A number','A date'],0,'Strings are immutable; trim returns a new string.'],['Which API is designed for locale-aware date display?', ['Intl.DateTimeFormat','Date.parseHTML','String.date','Math.format'],0,'Intl.DateTimeFormat provides locale-sensitive date formatting.'],['Why round currency calculations deliberately?', ['Binary floating-point can produce precision artifacts','JavaScript stores money as text','Math.round disables decimals','Numbers cannot be added'],0,'Floating-point representations are not exact for many decimal fractions.']],
    [['What is a closure?', ['A function retaining access to its lexical scope','A loop that cannot stop','A class without methods','A module file'],0,'A closure retains access to its surrounding lexical environment.'],['What is a callback?', ['A function passed for later or controlled invocation','A string returned from fetch','A special variable declaration','An error type'],0,'Callbacks are functions supplied to another operation.'],['What does a rest parameter collect?', ['Remaining arguments in an array','Only undefined values','Object properties','A promise result'],0,'Rest parameters collect trailing arguments into an array.']],
    [['Which collection stores unique values?', ['Set','Array only','Date','Weak string'],0,'Set enforces uniqueness.'],['Where should an error be caught?', ['Where recovery or a useful explanation is possible','Inside every single statement','Only in CSS','Never'],0,'Catch where the program can make a recovery decision.'],['What is a good way to build a total from an array?', ['reduce','querySelector','JSON.parse','setTimeout'],0,'reduce accumulates array values into one result.']]
  ],
  intermediate: [
    [['Which API creates a DOM element?', ['document.createElement','document.makeHTML','window.newNode','Element.parse'],0,'createElement creates a node.'],['Why use textContent for user text?', ['It inserts plain text rather than parsing HTML','It runs scripts faster','It validates an email','It saves the value'],0,'textContent treats content as text.'],['What should an accessible custom disclosure keep synchronized?', ['Its actual state and aria-expanded','The page title and URL','The color and font only','A hidden password'],0,'ARIA state must reflect the true interface state.']],
    [['Which event is the natural form-level submission event?', ['submit','hover','paint','resize'],0,'Forms emit submit when submitted.'],['What does event.currentTarget refer to?', ['The element with the current listener','Always the clicked child','The browser window only','The last DOM node'],0,'currentTarget is the listener element.'],['What lets a native button work from the keyboard?', ['Built-in browser semantics','A mouseover listener','A CSS animation','An image alt value'],0,'Native controls provide keyboard activation semantics.']],
    [['Does fetch reject automatically for HTTP 404?', ['No, check response.ok','Yes, always','Only in Chrome','Only when parsing text'],0,'HTTP errors still resolve to a Response.'],['Which UI states should a request represent?', ['Loading, success, empty, and error','Only success','Only loading','Only a spinner'],0,'These states make network work understandable.'],['What can AbortController do?', ['Cancel a request using its signal','Retry every failure','Parse HTML','Store a response permanently'],0,'AbortController signals cancellation to fetch.']]
  ],
  advanced: [
    [['When are two independent requests good candidates for Promise.all?', ['When the UI needs both results and can fail as one operation','When one depends on the other','Only after each is complete','Never'],0,'Promise.all runs them concurrently and waits for both.'],['What is a stale response race?', ['Old work overwrites newer state','A CSS selector matches twice','A promise has no then','A cache key is short'],0,'Out-of-order completion can overwrite newer results.'],['Why cap retries?', ['To prevent endless work and excess load','To hide every error','To make requests faster always','To avoid checking status'],0,'Retries need bounds and selective use.']],
    [['When is composition often preferable?', ['When behavior can be assembled without deep inheritance','For every single variable','Only in CSS','When hiding errors'],0,'Composition combines focused behaviors without complex hierarchies.'],['What does yield do in a generator?', ['Produces a value and pauses execution','Ends the entire browser','Creates a promise','Imports a module'],0,'yield returns a value and suspends generator execution.'],['What is a pure transformation?', ['Same input produces same output without shared mutation','A function that logs globally','A class with no constructor','A request without JSON'],0,'Purity makes behavior easier to test and reuse.']],
    [['Why use textContent for user-provided comments?', ['It prevents HTML interpretation','It encrypts the text','It validates permissions','It stores it in a database'],0,'It prevents treating user content as markup.'],['What do boundary tests focus on?', ['Edge cases such as empty and invalid input','Only the happy path','Color palettes','Deployment URLs only'],0,'Boundaries expose contract failures.'],['Where should secrets be kept?', ['Server-side configuration, outside frontend code','In JavaScript source','In the page title','In localStorage'],0,'Frontend code is visible to users; secrets belong on the server.']]
  ]
};
for (const level of Object.keys(extendedCurriculum)) {
  chapterTemplates[level].push(...extendedCurriculum[level]);
  lessonMaterial[level].push(...extendedLessons[level]);
  quizBank[level].push(...extendedQuizzes[level]);
}
const finalExamBank = {
  beginner: [
    { id: 'final-1', prompt: 'What is logged after `let total = 0; for (const n of [2, 3]) total += n;`?', options: ['5','23','0','NaN'], answer: 0 },
    { id: 'final-2', prompt: 'Which declaration should be used for a value that will be reassigned?', options: ['let','const','static','value'], answer: 0 },
    { id: 'final-3', prompt: 'What does `[1, 2, 3].map(n => n * 2)` return?', options: ['[2, 4, 6]','[1, 2, 3]','6','undefined'], answer: 0 },
    { id: 'final-4', prompt: 'What is the purpose of a function return value?', options: ['Give a result back to the caller','Print directly to the screen','Repeat a loop','Declare a variable'], answer: 0 },
    { id: 'final-5', prompt: 'Which check avoids converting types while comparing?', options: ['===','==','=','!='], answer: 0 }
  ],
  intermediate: [
    { id: 'final-1', prompt: 'Which API safely writes plain text into an element?', options: ['textContent','innerHTML','document.write','outerHTML'], answer: 0 },
    { id: 'final-2', prompt: 'Why use event delegation on a list?', options: ['One parent handler can handle its child actions','It disables event bubbling','It avoids all selectors','It stores data in the DOM'], answer: 0 },
    { id: 'final-3', prompt: 'What should happen before calling JSON.parse on saved data?', options: ['Handle missing or invalid values','Run it as code','Assume the shape is correct','Convert it to HTML'], answer: 0 },
    { id: 'final-4', prompt: 'How should a form prevent a full-page submission?', options: ['Call event.preventDefault()','Call window.stop()','Remove the submit button','Set the form to readonly'], answer: 0 },
    { id: 'final-5', prompt: 'When should the app request browser permission?', options: ['When the user invokes the related feature','Automatically on every page','Only after a failed request','Never explain why'], answer: 0 }
  ],
  advanced: [
    { id: 'final-1', prompt: 'What should fetch code do when response.ok is false?', options: ['Handle or throw an HTTP error','Assume the request succeeded','Retry forever','Parse as JavaScript'], answer: 0 },
    { id: 'final-2', prompt: 'Where does an awaited rejected promise go?', options: ['Into the surrounding try/catch','Into a CSS rule','It becomes null','It retries automatically'], answer: 0 },
    { id: 'final-3', prompt: 'What does a unit test usually isolate?', options: ['One small behavior','The full production deployment','A user account','The entire network'], answer: 0 },
    { id: 'final-4', prompt: 'What is a good basis for cache expiration?', options: ['A defined freshness policy','A random delay','An unlimited lifetime','The browser window size'], answer: 0 },
    { id: 'final-5', prompt: 'What should happen to required deployment configuration?', options: ['Validate it at startup and keep secrets out of source','Hard-code credentials','Ignore missing values','Print secret values in logs'], answer: 0 }
  ]
};
function buildCourse(id, title, level, description) {
  const chapters = chapterTemplates[level].map(([chapterTitle, titles], ci) => ({
    id: `${level}-chapter-${ci + 1}`, title: chapterTitle,
    lessons: titles.map((lessonTitle, li) => {
      const material = lessonMaterial[level][ci][li];
      return { id: `${level}-lesson-${ci + 1}-${li + 1}`, chapterId: `${level}-chapter-${ci + 1}`, title: lessonTitle, minutes: 12 + li * 3, ...material,
        objective: material.objective || `Understand ${lessonTitle.toLowerCase()} and apply it in a small JavaScript example.`,
        walkthrough: material.walkthrough || `${material.body} Run the example, change one input, and observe how the result changes.`,
        expected: material.expected || 'Use the console output to compare your result with the behavior described above.'
      };
    }),
    quiz: quizBank[level][ci].map(([prompt, sourceOptions, sourceAnswer, explanation], qi) => {
      const offset = (ci + qi) % sourceOptions.length;
      const options = [...sourceOptions.slice(offset), ...sourceOptions.slice(0, offset)];
      return { id: `q${qi + 1}`, prompt, options, answer: (sourceAnswer - offset + sourceOptions.length) % sourceOptions.length, explanation };
    })
  }));
  // Sample all chapters: three questions per chapter gives a meaningful
  // certification assessment instead of the old five-question placeholder.
  const examSource = quizBank[level].flatMap((chapterQuiz, chapterIndex) => chapterQuiz.map((question, questionIndex) => ({
    id: `final-${chapterIndex + 1}-${questionIndex + 1}`,
    prompt: question[0], options: question[1], answer: question[2], explanation: question[3]
  })));
  const examQuestions = examSource.map((question, index) => {
    const offset = index % question.options.length;
    const options = [...question.options.slice(offset), ...question.options.slice(0, offset)];
    return { ...question, options, answer: (question.answer - offset + question.options.length) % question.options.length };
  });
  return { id, title, level, description, chapters, lessons: chapters.flatMap((chapter) => chapter.lessons), finalExam: examQuestions };
}
const SEED_COURSES = [
  buildCourse('javascript-foundations', 'JavaScript, from the ground up', 'beginner', 'Learn core JavaScript through values, decisions, functions, and structured data.'),
  buildCourse('browser', 'Make the web respond', 'intermediate', 'Build responsive interfaces with the DOM, events, storage, and browser APIs.'),
  buildCourse('async', 'Work with the real world', 'advanced', 'Handle asynchronous data, structure applications, test, and ship reliable code.')
];

const SEED_ASSIGNMENTS = [
  { id: 'tip-calculator', title: 'Build a tip calculator', description: 'Create a small page that calculates tip and total from a bill amount and tip percentage.', courseId: 'javascript-foundations', dueLabel: 'Suggested: this week' },
  { id: 'array-checklist', title: 'Interactive checklist', description: 'Build a checklist that adds, completes, and removes tasks.', courseId: 'browser', dueLabel: 'Suggested: next week' }
];

function load() {
  try {
    const data = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    const users = Array.isArray(data.users) ? data.users.map((user) => ({ ...user, role: user.role || 'learner', level: user.level || 'beginner' })) : [];
    const posts = Array.isArray(data.posts) ? data.posts : [];
    const submissions = Array.isArray(data.submissions) ? data.submissions : [];
    const notifications = Array.isArray(data.notifications) ? data.notifications : [];
    const chatMessages = Array.isArray(data.chatMessages) ? data.chatMessages : [];
    const conversationRequests = Array.isArray(data.conversationRequests) ? data.conversationRequests : [];
    const privateMessages = Array.isArray(data.privateMessages) ? data.privateMessages : [];
    const bookmarks = Array.isArray(data.bookmarks) ? data.bookmarks : [];
    const lessonComments = Array.isArray(data.lessonComments) ? data.lessonComments : [];
    const workspaces = Array.isArray(data.workspaces) ? data.workspaces : [];
    const passwordResets = Array.isArray(data.passwordResets) ? data.passwordResets : [];
    const contactRequests = Array.isArray(data.contactRequests) ? data.contactRequests : [];
    const supportMessages = Array.isArray(data.supportMessages) ? data.supportMessages : [];
    const exerciseAttempts = Array.isArray(data.exerciseAttempts) ? data.exerciseAttempts : [];
    const nextId = (configured, records) => Math.max(Number(configured) || 1, records.reduce((max, item) => Math.max(max, Number(item.id) || 0), 0) + 1);
    const replies = posts.flatMap((post) => Array.isArray(post.replies) ? post.replies : []);
    return {
      users, posts, enrollments: data.enrollments || [],
      sessions: Array.isArray(data.sessions) ? data.sessions : [],
      loginAttempts: data.loginAttempts && typeof data.loginAttempts === 'object' ? data.loginAttempts : {},
      submissions, settings: data.settings || {}, notifications, quizAttempts: data.quizAttempts || [], examAttempts: data.examAttempts || [], certificates: data.certificates || [], chatMessages, conversationRequests, privateMessages,
      bookmarks, lessonComments, workspaces, passwordResets, contactRequests, supportMessages, exerciseAttempts,
      courses: Array.isArray(data.courses) && data.courses.length > 0 && data.courses.every((course) => Array.isArray(course.chapters) && course.chapters.every((chapter) => Array.isArray(chapter.quiz))) ? data.courses : SEED_COURSES, assignments: data.assignments || SEED_ASSIGNMENTS,
      nextUserId: nextId(data.nextUserId, users), nextPostId: nextId(data.nextPostId, posts),
      nextReplyId: nextId(data.nextReplyId, replies), nextSubmissionId: nextId(data.nextSubmissionId, submissions),
      nextNotificationId: nextId(data.nextNotificationId, notifications), nextChatId: nextId(data.nextChatId, chatMessages),
      nextConversationRequestId: nextId(data.nextConversationRequestId, conversationRequests), nextPrivateMessageId: nextId(data.nextPrivateMessageId, privateMessages),
      nextCommentId: nextId(data.nextCommentId, lessonComments), nextContactId: nextId(data.nextContactId, contactRequests), nextSupportId: nextId(data.nextSupportId, supportMessages)
    };
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return { users: [], posts: [], enrollments: [], sessions: [], loginAttempts: {}, submissions: [], settings: {}, notifications: [], quizAttempts: [], examAttempts: [], certificates: [], chatMessages: [], conversationRequests: [], privateMessages: [], bookmarks: [], lessonComments: [], workspaces: [], passwordResets: [], contactRequests: [], supportMessages: [], exerciseAttempts: [], courses: SEED_COURSES, assignments: SEED_ASSIGNMENTS, nextUserId: 1, nextPostId: 1, nextReplyId: 1, nextSubmissionId: 1, nextNotificationId: 1, nextChatId: 1, nextConversationRequestId: 1, nextPrivateMessageId: 1, nextCommentId: 1, nextContactId: 1, nextSupportId: 1 };
  }
}

let data = load();
function save() {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  const temp = `${FILE}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(data, null, 2), 'utf8');
  if (fs.existsSync(FILE)) {
    fs.copyFileSync(FILE, `${FILE}.bak`);
    for (let index = 4; index >= 1; index--) {
      const from = index === 1 ? `${FILE}.bak` : `${FILE}.bak.${index - 1}`;
      const to = `${FILE}.bak.${index}`;
      if (fs.existsSync(from)) fs.copyFileSync(from, to);
    }
  }
  fs.renameSync(temp, FILE);
}
function get() { return data; }

module.exports = { get, save };
