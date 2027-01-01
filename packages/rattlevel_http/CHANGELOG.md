# Changelog

What changed for a user of `rattlebell__rattlevel_http` in each release, the newest first.

## 0.2.1

### Features

- prove what the path, the signature, and the headers of a request can reach (#137)

### Fixes

- read an `accept` header right where a quoted text in it holds a comma or a semicolon (#137)
- save a download named `.` or `..` as `_` or `__` (#137)

## 0.2.0

### Breaking changes

- take the types of rattlebell__cookie and rattlebell__serialize at 0.2.0

Calls, types, and derives stay as they are. A project raises the other packages of `rattlevel` it names to `^0.2.0`
along with this one, and likewise a package of `fundamentals` or `io` that went to 0.2.0, such as `rattlebell__cookie`
or `rattlebell__serialize`. Your own `Source` or `Sink`, and your own `Deserialize` that gives `alone`, changes as the
changelog of `rattlebell__serialize` 0.2.0 says.

### Fixes

- read a path whose one parameter is an empty text as `None` where the type is an `Option`

## 0.1.2

### Features

- list the routes of a router with the middleware around them (#104)

## 0.1.0

### Features

- add the package rattlebell__rattlevel_http (#2, #3)
- let a middleware tell at the start what it gives and needs (#8)
- tell clients apart by their network, and tell one when to come back (#7)
- share the content type of a name and a boxed future that borrows (#16)
- validate typed input (#18)
- tell what is wrong with a list of names as one fault (#25)
- tell whether a body is a form, and take a signer for urls (#15)
- add the errors of fields and the flash data of a request (#37)
- let a handler take its connection over, and name trusted pages by one list (#40)
- give what a log tells of an error (#38)
- take what a middleware gave by one function, and make flash data of a JSON object (#35)
- say of a name that it has not the form its list asks for (#58)
- add AnyConnector, the connector of a program for several clients (#53)
- test as a browser does, and keep uploads (#79)
- refuse a zero byte in a text of an input, help a page show texts, and let a future hold a response (#82)
- let an extractor give every reason of its `check` as a list, and refuse a header by a `HeaderFault` (#90)
- ask a match over a fault, `FileKind`, or `ErrorFormat` for an arm for the rest, so a new one breaks no caller (#90)
