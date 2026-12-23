---
id: persistence
title: Databases
blurb: "Why a program keeps its data in a database, how to design tables, how to ask questions in SQL with joins and groups, and how a Python program hides its SQL behind a persistence layer."
sources:
  - "materials/notes/lecture-notes.pdf"
  - "materials/lectures/lecture-13-persistence.pptx"
  - "materials/sessions/ps-12.pptx"
  - "materials/sessions/ps-13.pptx"
  - "materials/exams/exam-2015-a.pdf"
  - "materials/exams/exam-2015-a-solution.pdf"
  - "materials/exams/exam-2016-a.pdf"
  - "materials/exams/exam-2016-a-solution.pdf"
  - "materials/exams/exam-2016-b.pdf"
  - "materials/exams/exam-2016-b-solution.pdf"
  - "materials/exams/exam-2017-a.pdf"
  - "materials/exams/exam-2017-a-solution.pdf"
  - "materials/exams/exam-2017-b.pdf"
  - "materials/exams/exam-2017-b-solution.pdf"
  - "materials/exams/exam-2018-a.pdf"
  - "materials/exams/exam-2018-a-solution.pdf"
  - "materials/exams/exam-2018-b.pdf"
  - "materials/exams/exam-2018-b-solution.pdf"
  - "materials/exams/exam-2019-a.pdf"
  - "materials/exams/exam-2019-a-solution.pdf"
  - "materials/exams/exam-2019-b.pdf"
  - "materials/exams/exam-2019-b-solution.pdf"
  - "materials/exams/exam-2020-a.pdf"
  - "materials/exams/exam-2020-a-solution.pdf"
  - "materials/exams/exam-2020-b.pdf"
  - "materials/exams/exam-2020-b-solution.pdf"
---

Until now the course dealt with a program **while it runs**. You built objects in memory, shared them between threads, and sent them over the network between a client and a server. All of that data has one thing in common: it lives inside a running process, and it disappears when the process ends.

This chapter solves the last problem of the course: **how does a program keep its data after the process ends?** The answer is a database. A database is managed by a dedicated run-time environment, and a program talks to it in a language called SQL.

The chapter has two halves, and four parts in this order:

1. **Why a database.** What is wrong with keeping data in memory, or in plain files.
2. **The relational model.** How data is organized in tables, and how to design the tables from your classes.
3. **SQL.** How to define tables, change their data, and ask questions about it. The heart of this part is the join.
4. **An application over a database.** A grading program in Python, built in four versions. Each version fixes what was painful in the one before, and the last ones give the pattern of DTOs, DAOs, and a repository.

## Why a database

Take a university. It keeps data about its students, its courses, and its departments. There are also rules between them, for example that a course has prerequisite courses.

A usual program holds this data in objects in memory: a `Student` object, a `Course` object, a `Department` object. Memory (RAM) has two drawbacks.

- **RAM is volatile.** When the process ends, or the power is cut, all the data is erased.
- **RAM is limited and expensive.** Many applications deal with data that is much larger than the RAM.

So the data must be kept on **disk**. Data on disk stays after the process ends, and a disk is far larger and cheaper than RAM. The question is how to organize it there.

### A first try: plain files

The simplest idea is to write every object to a file. You already know how: serialize the object to bytes, with methods such as `toFile(OutputStream)` and `fromFile(InputStream)`, as in [The command-invocation server](topic:serialization).

Think of this as keeping all the papers of an office in one big box. Nothing is lost, and yet the box is very hard to work with. Plain files have six drawbacks.

- **Retrieving data is slow.** To find the second-year computer-science students, the program must open the files one by one, and turn each one back into an object first.
- **Updating data is hard.** Adding a grade to a group of students is complex and not efficient.
- **Concurrency is your problem.** Several processes that share the files need locks, and you must manage the locks by hand.
- **There are no transactions.** A transaction is a series of operations in which the failure of one returns the state to what it was before. Withdrawing money from an ATM is one: if the machine fails in the middle, the account must not change. Files give no such support.
- **Security is your problem.** The permissions must be managed by hand.
- **There is no abstraction.** The code depends on the programming language, on the file system, and on the operating system.

### The fix: a database management system

Go back to the office. Instead of a box, the office has an archive with an archivist. You do not touch the shelves. You ask the archivist: "Give me the files of all second-year students." How the archive is arranged inside is not your business.

That archivist is a **dedicated run-time environment for data**. It is called a **DataBase Management System (DBMS)**. Examples are MySQL, Microsoft SQL Server, Oracle, and SQLite.

A DBMS is built in layers, and each layer answers one of the drawbacks of plain files:

- access to the disk and the files,
- operations on the data (adding, updating, deleting),
- retrieving data (running queries, and optimizing them),
- transaction management,
- security.

This course does not deal with how a DBMS is built. That belongs to the databases course. Here you learn only how to **use** one: how to define the data model, and how to perform operations through it.

:::check id=chk-db-why
A program writes each of its objects to its own file on disk. Which problem does this design **not** have?

- [ ] Finding the objects with a certain property is slow
- [x] The data is erased when the process ends
- [ ] Two processes that update the same file need locks written by hand

Files are on disk, so the data survives the process. That part works. The other two are the reasons to move from files to a DBMS.
:::

### Recap: why a database

- Data in memory is erased when the process ends, and memory is limited.
- Plain files keep the data, but retrieving, updating, sharing, and securing it are all left to you.
- A DBMS is a run-time environment for data. It does all of that for you, behind one interface.
- This course teaches how to use a DBMS, not how to build one.

## The relational model

Before any code, you need a way to describe the data. A **data model** is an abstract description of information: the data, and the operations on it, with no dependence on how the data is stored.

There are three common data models.

- **A relational data model.** The information is organized in tables with fields, relations between them, and keys. This is the classic model, and the one this course uses.
- **A key-value data model (NoSQL).** One big table maps a key to an object, like a `HashMap` on disk. It fits very large data. Examples are Redis, MongoDB, and Berkeley DB.
- **An object-oriented data model.** The database holds objects, and you retrieve them by their properties (all the students whose `year` field is 2). An **ORM** (Object Relational Mapping) tool such as Hibernate gives the programmer this view of objects on disk.

The rest of the chapter is about the relational model.

### Tables, records, and fields

In a relational data model, information is organized in **tables** (also called relations). Here is a small table of students. It will stay with us for the whole chapter.

| Id | Name | Login | DeptId |
| --- | --- | --- | --- |
| 5 | Ringo | ring | 202 |
| 17 | Dina | din | 201 |
| 89 | Danny | dan | 202 |

Three words describe it.

- **A record** is one row of the table. It is the basic unit of information. This table has three records, one for each student.
- **A field** is one column. A field has a name and a type, for example `Id` of type `integer`.
- **A table** is a set of fields. The students table has an id number, a name, a login, and a department.

A field may carry more requirements, beyond its type.

- **`UNIQUE`:** no two records have the same value in this field. No two students have the same id number.
- **`NOT NULL`:** every record must have a value in this field. Every student has a name. A missing value is written `NULL`.

One more tool belongs to a field: an **index**. An index on a field makes searching by that field efficient, like the index in the last pages of a book. Without it, the DBMS reads the whole table to find one name. An index costs space and work, so you define one only on the fields you usually search by, such as the student's name.

### Primary keys and foreign keys

Two kinds of field hold the whole model together.

The first is the **primary key** (מפתח ראשי). Think of an id card number. Two people may share a name, but never an id number, so the number is how an office finds exactly one person. A primary key is a field, or a set of fields, whose value is different in every row. In the students table it is `Id`.

The second is the **foreign key** (מפתח זר). Look at the column `DeptId`. It does not hold a department. It holds the **number** of a department, and the department itself is a row in another table:

| Id | Name | Building |
| --- | --- | --- |
| 201 | math | 58 |
| 202 | cs | 37 |

Dina's row says `201`. To learn her department, you look up the row with `Id` 201 in the departments table, and find `math`. This is like a library card that says "book number 4172" instead of copying the whole book. A foreign key is the relational version of a pointer.

The database guards this pointer. A student row with `DeptId` 9 would point at a department that does not exist, so the database rejects it. This guarantee is called **referential integrity**.

:::definition id=def-relational title="Principles of the relational model" source="materials/lectures/lecture-13-persistence.pptx"

- **Table:** a table represents either a kind of entity or a relationship between entities. Each row is one record, and each column is one attribute.
- **Primary key (מפתח ראשי):** a column, or a set of columns, whose value is different in every row, so it identifies each row uniquely.
- **Foreign key (מפתח זר):** a column whose values must match a key in another table. It is the relational version of a pointer.
- **Referential integrity:** the database rejects any foreign-key value that does not match a row in the other table.
:::

So the model has two kinds of constraints. **Local** constraints are about the content of one table: the type, uniqueness, not null. Constraints **between tables** are the foreign keys.

:::check id=chk-db-key
In the students table, Dina's row holds `201` in the column `DeptId`. What is that value?

- [ ] A copy of the department's name
- [x] The primary key of a row in the departments table
- [ ] The primary key of Dina's own row

`DeptId` is a foreign key: it holds the key of a row in another table. Dina's own primary key is her `Id`, 17.
:::

### The four operations

The relational model has four kinds of operations: **adding** a record to a table, **updating** fields of a record, **deleting** a record, and **retrieving** data.

Retrieving is the rich one. It is built from four smaller operations.

**Selection** chooses some of the **rows**, by a criterion. "The students of department 202" keeps two of the three rows:

| Id | Name | Login | DeptId |
| --- | --- | --- | --- |
| 5 | Ringo | ring | 202 |
| 89 | Danny | dan | 202 |

**Projection** chooses some of the **columns**. "Only the students' names" keeps one of the four columns:

| Name |
| --- |
| Ringo |
| Dina |
| Danny |

**Operations on groups** treat tables as sets of rows: union, intersection, difference, and Cartesian product. The Cartesian product of two tables pairs every row of the first with every row of the second.

**Join** is the central operation. It retrieves records from different tables, under the constraint that certain fields match. "Each student with the name of their department" is a join. In other words, a join is a Cartesian product, then a selection, then a projection. You will see exactly that, step by step, in the section on joins.

### Recap: the relational model

- Data is kept in tables. A row is a record, and a column is a field with a name and a type.
- A field may be `UNIQUE` or `NOT NULL`. An index makes searching by a field fast.
- A primary key identifies each row. A foreign key holds the key of a row in another table, like a pointer.
- The operations are adding, updating, deleting, and retrieving. Retrieving is built from selection (rows), projection (columns), set operations, and join.

## From classes to tables

You have data in objects, and you must keep it in a relational database. So you must define a data model for it: a set of tables with fields, and the connections between them through keys. The rules follow object-oriented design. This class is the example.

```java
class Student {
    int id;
    String name, login;
    Department department;
    List<Course> courses;
}
```

It has three kinds of field: simple values (`id`, `name`, `login`), one object (`department`), and a list of objects (`courses`). Each kind has its own rule.

### Rule 1: a class is a table

The fields of the class become the fields of the table, with matching types. Where a field requires uniqueness, or requires a value, define it as `UNIQUE` or `NOT NULL`.

The simple fields of `Student` give this table. The statement that creates it is explained in the next section. For now, read it as a list of columns and their types.

```sql
CREATE TABLE Students (
  Id INTEGER PRIMARY KEY,
  Name TEXT NOT NULL
);
```

Every `Student` object becomes one row of `Students`.

### Rule 2: an object field is a foreign key

The field `department` is an object. Each student has one department, and a department has many students. This is a **one-to-many** relation.

A naive attempt is to copy the department's fields into every student row:

| Id | Name | DeptName | Building |
| --- | --- | --- | --- |
| 5 | Ringo | cs | 37 |
| 17 | Dina | math | 58 |
| 89 | Danny | cs | 37 |

The pair `cs`, `37` is now stored twice, and in a real university it is stored thousands of times. If the department moves to another building, every one of those rows must be updated. If one row is missed, the table says two different things about the same department.

The fix is rule 2: **the object gets its own table, and the current table holds a "pointer" to it.** The department is stored once, in a departments table, and each student row holds only the department's key. That is the column `DeptId` you saw before. The field it points at must be unique, and usually it is the other table's primary key.

Notice where the foreign key sits: on the **"many" side**. Each student row has room for one department number. A department row could not hold its students, because it has many of them.

### Rule 3: a list is one more table

The field `courses` is a list. A student takes many courses, and a course has many students. This is a **many-to-many** relation (N:M).

A foreign key does not work here. A student row has room for one course number, and Dina takes two courses. Squeezing a list into one field, such as the text `"7, 8"`, also fails: the database cannot match a piece of text against the keys of another table.

The fix is rule 3: **a list in a many-to-many relation becomes one more table.** It is called an intermediate table, or a **junction table**. Each of its rows says one fact: "this student takes this course".

```sql
CREATE TABLE Courses (
  Id INTEGER PRIMARY KEY,
  Title TEXT NOT NULL
);

CREATE TABLE Enrollment (
  StudentId INTEGER REFERENCES Students(Id),
  CourseId INTEGER REFERENCES Courses(Id),
  PRIMARY KEY (StudentId, CourseId)
);

```

Each of the two fields of `Enrollment` is a foreign key. Neither field alone is unique, because a student appears once for each course. The **pair** is unique, so the pair together is the primary key.

With Dina (17) and Danny (89) both taking courses 7 and 8, the junction table has four rows:

| StudentId | CourseId |
| --- | --- |
| 17 | 7 |
| 17 | 8 |
| 89 | 7 |
| 89 | 8 |

Dina's list of courses is every row whose `StudentId` is 17. The list of students of course 7 is every row whose `CourseId` is 7. One table serves both directions.

### Rules 4 and 5: indexes and a primary key

Two more rules complete the design.

**Rule 4: add an index to the fields that are central in retrieving data.** A foreign key is also an index, built in, since many queries are based on it.

**Rule 5: every table must have a primary key.** It is a field, or a set of fields, that is unique, not null, and an index. So there is always one way to retrieve a record uniquely and efficiently.

:::check id=chk-db-junction
A class `Doctor` has a field `List<Patient> patients`. A doctor has many patients, and a patient visits many doctors. How is the list stored?

- [ ] As a column of the doctors table that holds the patients' ids as text
- [ ] As a foreign key column in the doctors table
- [x] As one more table, where each row holds a doctor id and a patient id

Many-to-many needs a junction table. A foreign key column has room for one value only, and a list written as text cannot be matched against the patients table.
:::

### Recap: designing tables

- A class becomes a table, and each object becomes a row.
- A field that is one object becomes a foreign key, placed on the "many" side.
- A list in a many-to-many relation becomes a junction table. Its two fields are foreign keys, and the pair is its primary key.
- Never store the same data twice. Store it once and point at it.
- Every table has a primary key, and the fields you search by get an index.

## SQL: defining the tables

**SQL** (Structured Query Language) is the interface between applications and a database management system. It is **generic**: every relational DBMS supports it, so an application does not depend on the system it works with. (Variants grew over the years. This course deals with classic SQL.)

SQL has two parts. One manages the **structure** of the database: this section. The other manages the **data**: the sections after it.

### The four tables of the university

The part that manages the structure is called the **Data Definition Language (DDL)**. It creates, changes, and removes tables, keys, and indexes. Here is the university's data model, table by table. Read each statement as: the table's name, then a list of fields, each with its type and its requirements.

A department has an id, a unique name, and a building. Its name gets an index, because queries look departments up by name.

```sql
CREATE TABLE Departments (Id INTEGER PRIMARY KEY,
                          Name VARCHAR(20) UNIQUE NOT NULL,
                          Building INTEGER);
CREATE INDEX idx_departments_name ON Departments(Name);
```

`VARCHAR(20)` is text of up to 20 characters.

A student belongs to a department. Look at the last line: it declares `DeptId` as a foreign key into `Departments`.

```sql
CREATE TABLE Students (Id INTEGER PRIMARY KEY,
                       Name VARCHAR(20) NOT NULL,
                       Login VARCHAR(10) UNIQUE,
                       DeptId INTEGER,
                       FOREIGN KEY (DeptId) REFERENCES Departments(Id));
```

A course has a unique name and a number of credit points (`NAKAZ`).

```sql
CREATE TABLE Courses (Id INTEGER PRIMARY KEY,
                      Name VARCHAR(20) UNIQUE NOT NULL,
                      NAKAZ INTEGER);
```

Students and courses are many-to-many, so a junction table connects them. It holds one row for each student, course, and year, together with the grade. Its primary key is the three fields together, so a student may take the same course again in another year.

```sql
CREATE TABLE StudentsCourses (StudId INTEGER,
                              CourseId INTEGER,
                              Year INTEGER,
                              Grade INTEGER,
                              PRIMARY KEY (StudId, CourseId, Year),
                              FOREIGN KEY (StudId) REFERENCES Students(Id),
                              FOREIGN KEY (CourseId) REFERENCES Courses(Id));
```

The database enforces these keys on every insert.

:::check id=chk-fk
The value 9 in `Students.DeptId`, when `Departments` contains the ids 1 and 2, breaks which constraint?

- [ ] `PRIMARY KEY` on `Students.Id`
- [x] the foreign key from `DeptId` to `Departments.Id`
- [ ] `NOT NULL` on `Students.Name`

- **The foreign key** requires every `DeptId` to match the key of some row in `Departments`. No department has id 9, so the value is rejected.
- **The primary key** only requires `Students.Id` to be unique, and `NOT NULL` only requires `Name` to have a value, so neither is affected.
:::

### Changing and removing tables

The DDL has more commands. These four remove a table, remove an index, add a column to an existing table, and remove a column.

```sql
DROP TABLE Students;
DROP INDEX idx_departments_name;
ALTER TABLE Students ADD COLUMN Email VARCHAR(50);
ALTER TABLE Students DROP COLUMN Email;
```

One more term: a **schema** is a namespace that holds tables and their relations. One database may hold several schemas, to separate subjects or permissions. `CREATE SCHEMA University;` creates one, `CREATE TABLE University.Faculty ...` creates a table inside it, and `DROP SCHEMA University;` removes it.

## SQL: changing the data

The second part of SQL is the **Data Manipulation Language (DML)**. It adds, changes, deletes, and retrieves records. This section fills the four tables, one statement at a time. Some statements fail on purpose, to show the constraints at work.

### Adding records with INSERT

An `INSERT` names the table, the fields, and one value for each field. The first attempt adds Dina to department 201.

```sql
INSERT INTO Students(Id, Name, Login, DeptId) VALUES(17, 'Dina', 'din', 201)

```

**This fails.** There is no department whose `Id` is 201 yet, so the foreign key rejects the row. The departments must exist first. The next five statements run in order.

```sql
INSERT INTO Departments(Id, Name, Building) VALUES(201, 'math', 58)
INSERT INTO Departments(Id, Name, Building) VALUES(202, 'cs', 37)
INSERT INTO Students(Id, Name, Login, DeptId) VALUES(17, 'Dina', 'din', 201)
INSERT INTO Students(Id, Name, Login, DeptId) VALUES(89, 'Danny', 'dan', 202)
INSERT INTO Students(Id, DeptId) VALUES(5, 202)

```

The first four succeed. **The last one fails**, because it gives no `Name`, and the field `Name` in `Students` was defined as `NOT NULL`.

```sql
INSERT INTO Students(Id, Name, DeptId) VALUES(5, 'Ringo', 202)

```

This one succeeds. The field `Login` received no value, so it is `NULL`. That is fine, since `Login` was not required to be `NOT NULL`.

Now the courses, and the grades.

```sql
INSERT INTO Courses(Id, Name, NAKAZ) VALUES(7, 'infi', 4)
INSERT INTO Courses(Id, Name, NAKAZ) VALUES(8, 'spl', 4)
INSERT INTO Courses VALUES(9, 'ppl', 4)
INSERT INTO StudentsCourses(StudId, CourseId, Year, Grade) VALUES(17, 7, 18, 70)
INSERT INTO StudentsCourses(StudId, CourseId, Year, Grade) VALUES(17, 8, 19, 90)
INSERT INTO StudentsCourses(StudId, CourseId, Year, Grade) VALUES(89, 7, 18, 80)
INSERT INTO StudentsCourses(StudId, CourseId, Year, Grade) VALUES(89, 8, 19, 85)

```

The statement for `ppl` leaves out the field names. That is allowed when the values come in the order of the table's columns. It is not recommended: a later change in the table's structure then breaks the code.

Here is what the database holds now. Every example in the rest of the SQL part runs on these four tables, so it is worth a careful look. Notice two things: Ringo has no grades, and nobody takes `ppl`.

`Departments`:

| Id | Name | Building |
| --- | --- | --- |
| 201 | math | 58 |
| 202 | cs | 37 |

`Students`:

| Id | Name | Login | DeptId |
| --- | --- | --- | --- |
| 5 | Ringo | NULL | 202 |
| 17 | Dina | din | 201 |
| 89 | Danny | dan | 202 |

`Courses`:

| Id | Name | NAKAZ |
| --- | --- | --- |
| 7 | infi | 4 |
| 8 | spl | 4 |
| 9 | ppl | 4 |

`StudentsCourses`:

| StudId | CourseId | Year | Grade |
| --- | --- | --- | --- |
| 17 | 7 | 18 | 70 |
| 17 | 8 | 19 | 90 |
| 89 | 7 | 18 | 80 |
| 89 | 8 | 19 | 85 |

### Changing records with UPDATE

An `UPDATE` names the table and the new value. The first attempt wants to give Ringo a login.

```sql
UPDATE Students SET Login = 'ring'

```

With no `WHERE`, this changes the `Login` field of **all** the students. That is not what was meant. It also fails, because `Login` was defined as `UNIQUE`, and three students cannot share one login. The fix is a criterion, written with `WHERE`:

```sql
UPDATE Students SET Login = 'ring' WHERE Name = 'Ringo'

```

Now only Ringo's row changes, and his `Login` is `ring`.

:::trap
`UPDATE Students SET Login = NULL` has no `WHERE` either, and yet it **succeeds** on all the rows. `UNIQUE` forbids two equal values, and several missing values do not count as equal.
:::

### Removing records with DELETE

A `DELETE` removes one record, the records that fit a criterion, or all the records of a table. These three lines show the three forms. They are examples only: the rest of the chapter keeps all the rows.

```sql
DELETE FROM Students WHERE Id = 5
DELETE FROM StudentsCourses WHERE Year < 1900
DELETE FROM StudentsCourses

```

The first removes Ringo. The second removes the grades of years before 1900, which here is no row at all. The third has no `WHERE`, so it empties the table.

:::check id=chk-db-update-where
A table `Courses` has three rows. What does `UPDATE Courses SET NAKAZ = 5` do?

- [ ] It changes only the first row
- [x] It changes all three rows
- [ ] It fails, because an `UPDATE` must have a `WHERE`

With no `WHERE`, an `UPDATE` or a `DELETE` applies to every row of the table. `NAKAZ` is not `UNIQUE`, so nothing stops it.
:::

### Recap: defining and changing data

- `CREATE TABLE` lists the fields, their types, and the constraints: `PRIMARY KEY`, `FOREIGN KEY`, `UNIQUE`, `NOT NULL`.
- The database checks every constraint on every `INSERT` and `UPDATE`, and rejects a statement that breaks one.
- A row can point only at a row that already exists, so the pointed-at table is filled first.
- `UPDATE` and `DELETE` with no `WHERE` apply to all the rows.

## Retrieving data with a query

A query asks the database a question, and the answer is always a table. The general structure has three parts: `SELECT` (which fields), `FROM` (which tables), `WHERE` (which records).

### Queries on one table

Start with one table, `Students`. Each of the next five queries is followed by its result.

`SELECT *` means every field, and no `WHERE` means every record.

```sql
SELECT * FROM Students
```

| Id | Name | Login | DeptId |
| --- | --- | --- | --- |
| 5 | Ringo | ring | 202 |
| 17 | Dina | din | 201 |
| 89 | Danny | dan | 202 |

A list of fields after `SELECT` keeps only those columns. This is projection.

```sql
SELECT Id, Name FROM Students
```

| Id | Name |
| --- | --- |
| 5 | Ringo |
| 17 | Dina |
| 89 | Danny |

A `WHERE` keeps only the rows that fit. This is selection.

```sql
SELECT * FROM Students WHERE Id = 17
```

| Id | Name | Login | DeptId |
| --- | --- | --- | --- |
| 17 | Dina | din | 201 |

Both together: some of the records, and some of the fields.

```sql
SELECT Id, Name FROM Students WHERE Id < 50
```

| Id | Name |
| --- | --- |
| 5 | Ringo |
| 17 | Dina |

`LIKE` compares text against a pattern, where `%` stands for any text. `'D%'` means "starts with D".

```sql
SELECT * FROM Students WHERE Name LIKE 'D%'
```

| Id | Name | Login | DeptId |
| --- | --- | --- | --- |
| 17 | Dina | din | 201 |
| 89 | Danny | dan | 202 |

### Why one table is rarely enough

Information in the relational model is kept **compactly**. Nothing is repeated, except as a "pointer", a foreign key. That was the whole point of the design rules.

The price comes when you read. The table `StudentsCourses` says that student 17 got 70 in course 7. A person wants to read "Dina got 70 in infi". The name `Dina` is in `Students`, and the name `infi` is in `Courses`. So retrieving information usually means **joining** records from different tables.

The running task for the next pages: **retrieve the students' names, the names of their courses, and the grades.** We build the query in steps.

### A failed attempt: only listing the tables

Step 1: write `SELECT`, and list the fields you want. Each field is written with its table, as `Table.Field`, because two tables have a field called `Name`.

Step 2: write `FROM`, and list the tables that appear in the `SELECT` line.

```sql
SELECT Students.Name, Courses.Name, StudentsCourses.Grade
FROM Students, Courses, StudentsCourses

```

This query runs, and its answer is useless. With no rule for matching, the database returns the **Cartesian product**: every student, with every course, with every grade row. That is 3 × 3 × 4 = 36 rows. Here are a few of them.

| Students.Name | Courses.Name | Grade |
| --- | --- | --- |
| Ringo | infi | 70 |
| Ringo | ppl | 70 |
| Dina | infi | 70 |
| Dina | ppl | 85 |
| Danny | spl | 90 |
| ... | ... | ... |

Most rows are wrong. `Ringo ppl 70` puts together a student with no grades, a course that nobody takes, and a grade that belongs to Dina. The query needs **a criterion for matching between the tables**. The right criterion is given by the foreign keys.

### The fix: INNER JOIN

Step 3: describe the connection between the tables through the foreign keys, with the keyword `JOIN`. If a table is needed only to connect two others, add it too.

Think of two lists on paper: a list of grades that shows only student numbers, and a list of students with their numbers and names. To write the names next to the grades, you go over the lists and put together the lines **with the same student number**. A join does exactly that.

```sql
SELECT Students.Name, Courses.Name, StudentsCourses.Grade
FROM (Students INNER JOIN StudentsCourses ON Students.Id = StudentsCourses.StudId)
     INNER JOIN Courses ON StudentsCourses.CourseId = Courses.Id

```

The query has two joins, so follow it in two steps.

**The first join** is the part in parentheses. It pairs each row of `Students` with the rows of `StudentsCourses` that have the same student number. The word `ON` states the condition.

| Row of Students | Rows of StudentsCourses where StudId is the same | Pairs made |
| --- | --- | --- |
| 5 Ringo | none | 0 |
| 17 Dina | (17, 7, 18, 70) and (17, 8, 19, 90) | 2 |
| 89 Danny | (89, 7, 18, 80) and (89, 8, 19, 85) | 2 |

Each pair becomes one long row, with the fields of both tables side by side. Ringo made no pair, so he is not in the result.

| Students.Id | Name | DeptId | StudId | CourseId | Year | Grade |
| --- | --- | --- | --- | --- | --- | --- |
| 17 | Dina | 201 | 17 | 7 | 18 | 70 |
| 17 | Dina | 201 | 17 | 8 | 19 | 90 |
| 89 | Danny | 202 | 89 | 7 | 18 | 80 |
| 89 | Danny | 202 | 89 | 8 | 19 | 85 |

**The second join** takes these four rows, and pairs each one with the row of `Courses` that has the same course number. Every row finds exactly one course. The course `ppl` (9) is matched by no row, so it is not in the result.

| Name | CourseId | Grade | Courses.Id | Courses.Name | NAKAZ |
| --- | --- | --- | --- | --- | --- |
| Dina | 7 | 70 | 7 | infi | 4 |
| Dina | 8 | 90 | 8 | spl | 4 |
| Danny | 7 | 80 | 7 | infi | 4 |
| Danny | 8 | 85 | 8 | spl | 4 |

**Last, the `SELECT` line** keeps three of the columns. This is the answer.

| Students.Name | Courses.Name | Grade |
| --- | --- | --- |
| Dina | infi | 70 |
| Dina | spl | 90 |
| Danny | infi | 80 |
| Danny | spl | 85 |

Compare with the failed attempt. The Cartesian product had 36 rows. The two `ON` conditions kept the 4 rows in which the numbers really match. That is why a join is described as a Cartesian product, then a selection, then a projection.

Three notes about the syntax.

- **`ON`** states the connection between the two tables being joined.
- **`INNER`** is the default, so the word may be left out: `JOIN` alone is an inner join.
- **`AS`** gives a table a temporary name for the query: `FROM Students AS S`, and then `S.Name`. The word `AS` itself may be left out. With two names, the same table can even be joined to itself.

:::check id=chk-db-inner
The tables are the four university tables, with Ringo who has no grades.

In the inner join of `Students` and `StudentsCourses` on the student number, Dina appears in {{=2 rows|1 row|4 rows}}, and Ringo appears in {{=no row|1 row, with nulls|2 rows}}.

Dina matches two grade rows, so she is in two pairs. Ringo matches none, and an inner join keeps only pairs.
:::

### Filtering and sorting a join

Step 4: to get only some of the records, add a `WHERE` part. It is a selection on the joined rows. For example, only the students of the mathematics department:

```sql
SELECT Students.Name, Courses.Name, StudentsCourses.Grade
FROM (Students INNER JOIN StudentsCourses ON Students.Id = StudentsCourses.StudId)
     INNER JOIN Courses ON StudentsCourses.CourseId = Courses.Id
WHERE Students.DeptId = 201

```

Of the four joined rows, only Dina's two have `DeptId` 201.

| Students.Name | Courses.Name | Grade |
| --- | --- | --- |
| Dina | infi | 70 |
| Dina | spl | 90 |

The `WHERE` may use a field that is not shown in the result, as `DeptId` here. To show the department's name as well, join one more table: add `INNER JOIN Departments ON Students.DeptId = Departments.Id`, and `Departments.Name` to the `SELECT` line.

Step 5: to sort the results, add an `ORDER BY` part. Without it the order is the database's choice, and the default is the order of the primary key. The next query sorts ascending (`ASC`) by the students' names, and inside each name, descending (`DESC`) by the grades.

```sql
SELECT Students.Name, Courses.Name, StudentsCourses.Grade
FROM (Students INNER JOIN StudentsCourses ON Students.Id = StudentsCourses.StudId)
     INNER JOIN Courses ON StudentsCourses.CourseId = Courses.Id
WHERE Courses.NAKAZ = 4
ORDER BY Students.Name ASC, StudentsCourses.Grade DESC

```

All four rows pass the `WHERE`, since both courses have 4 credit points. `Danny` comes before `Dina` in the alphabet, and each student's higher grade comes first.

| Students.Name | Courses.Name | Grade |
| --- | --- | --- |
| Danny | spl | 85 |
| Danny | infi | 80 |
| Dina | spl | 90 |
| Dina | infi | 70 |

### Recap: queries and joins

- A query has `SELECT` (the columns), `FROM` (the tables), and `WHERE` (the rows). Its answer is a table.
- Listing tables with no condition gives the Cartesian product: every combination of rows.
- A join pairs the rows whose fields match, and the condition after `ON` follows a foreign key.
- An inner join keeps only pairs. A row with no partner does not appear.
- `WHERE` filters the joined rows, and `ORDER BY` sorts the result.

## Outer joins

The join query of the last section has a blind spot. It never shows Ringo, and it never shows `ppl`.

### What an inner join leaves out

An `INNER JOIN` requires a **two-sided** match. A student appears only if some grade row matches, and a course appears only if some grade row matches. So the result shows neither the course `ppl`, which no student takes, nor the student Ringo, who takes no course.

Sometimes that is exactly what you want. Sometimes it is not: a list of all the courses, with whoever takes them, should show `ppl` too, with an empty place for the student.

### LEFT, RIGHT, and FULL

Go back to the two paper lists. This time you decide that **every line of one list must appear** in the result. A line with no partner still appears, and you leave the partner's place empty.

That is an **outer join**. It requires only a **one-sided** match: all the rows of one table appear. Where a row has no match in the other table, `NULL` fills the other table's fields.

- **`LEFT JOIN`** keeps every row of the table on the left of the word `JOIN`.
- **`RIGHT JOIN`** keeps every row of the table on the right.
- **`FULL JOIN`** keeps every row of both.

The word `OUTER` may be written or left out: `LEFT OUTER JOIN` is the same as `LEFT JOIN`.

**All the courses, plus the students who take them.** The first join stays an inner join. The second becomes a right join, and the table on its right is `Courses`, so every course is kept.

```sql
SELECT Students.Name, Courses.Name, StudentsCourses.Grade
FROM (Students INNER JOIN StudentsCourses ON Students.Id = StudentsCourses.StudId)
     RIGHT OUTER JOIN Courses ON StudentsCourses.CourseId = Courses.Id

```

The four pairs are the same as before. The course `ppl` has no pair, and the right join adds it anyway, with `NULL` in the fields that come from the left side.

| Students.Name | Courses.Name | Grade |
| --- | --- | --- |
| Dina | infi | 70 |
| Dina | spl | 90 |
| Danny | infi | 80 |
| Danny | spl | 85 |
| NULL | ppl | NULL |

**All the students, plus the courses they take.** Now the table to keep is `Students`, and it is on the left.

```sql
SELECT Students.Name, Courses.Name, StudentsCourses.Grade
FROM (Students LEFT OUTER JOIN StudentsCourses ON Students.Id = StudentsCourses.StudId)
     LEFT OUTER JOIN Courses ON StudentsCourses.CourseId = Courses.Id

```

Follow Ringo through the two steps. After the first left join he has a row, with `NULL` in all the fields of `StudentsCourses`:

| Students.Id | Name | StudId | CourseId | Grade |
| --- | --- | --- | --- | --- |
| 17 | Dina | 17 | 7 | 70 |
| 17 | Dina | 17 | 8 | 90 |
| 89 | Danny | 89 | 7 | 80 |
| 89 | Danny | 89 | 8 | 85 |
| 5 | Ringo | NULL | NULL | NULL |

The second join looks for a course whose `Id` equals Ringo's `CourseId`. His `CourseId` is `NULL`, and `NULL` matches nothing. Because the second join is also a left join, his row is kept, with `NULL` for the course name.

| Students.Name | Courses.Name | Grade |
| --- | --- | --- |
| Dina | infi | 70 |
| Dina | spl | 90 |
| Danny | infi | 80 |
| Danny | spl | 85 |
| Ringo | NULL | NULL |

:::trap
Both joins must be left joins here. An inner join to `Courses` in the second step would drop Ringo again, because his null `CourseId` matches no course.
:::

**All the students, plus all the courses.** Use `FULL JOIN` in both places. The result is the four matched rows, plus `NULL ppl NULL` and `Ringo NULL NULL`.

:::check id=chk-db-left
`A LEFT JOIN B ON ...` is run, and one row of `A` matches no row of `B`. What happens to that row?

- [ ] It does not appear in the result
- [x] It appears once, with `NULL` in the fields of `B`
- [ ] It appears once for every row of `B`

A left join keeps every row of the left table. With no partner, the partner's fields are filled with `NULL`. Dropping the row is what an inner join does.
:::

### A worked example: Alice, Bob, and two courses

Here is the same idea on a different small database, with a picture. Alice is enrolled in `prog`. Bob is enrolled in nothing. The course `systems` has no students.

![INNER JOIN of Alice to prog. Bob and systems are marked because they have no junction row, so they are absent from the result](../../web/public/figures/sql-join.svg)

:::problem id=worked-inner-join title="What an inner join returns" source="materials/lectures/lecture-13-persistence.pptx" kind=worked solution_origin=source
Alice is enrolled in `prog`. Bob is enrolled in nothing. Both `prog` and `systems` exist. What does this query return, and what does a left join add?

```sql
SELECT S.name, C.name
FROM Students S
INNER JOIN StudentsCourses SC ON S.id = SC.student_id
INNER JOIN Courses C ON SC.course_id = C.id;
```

:::solution

- **The inner join returns one row:** Alice with `prog`.
- **Bob is missing,** because he has no row in the junction table, so there is nothing to match.
- **`systems` is missing too,** because no student takes it.
- **With left joins starting from `Students`:** the result still has Alice with `prog`, and now also Bob, with null as his course name, because every row of the left table is kept.
- **`systems` is still missing** with a left join, because the join keeps every student, not every course.
- **To keep every course instead,** you would join in the other direction (a right join toward `Courses`). That would show `systems` with a null student, and leave Bob out.
:::
:::

### UNION and IS NULL

Two more tools go together with outer joins.

A **`UNION`** puts the rows of two queries together into one result. It gives another way to get "all the students, plus all the courses": write the right-join query, then the word `UNION`, then the left-join query restricted to the rows it adds. Those are the rows where the course is missing, so the restriction is `WHERE Courses.Name IS NULL`.

**`IS NULL` and `IS NOT NULL`** are the way to ask in a `WHERE` part whether a value is missing.

### Recap: outer joins

- An inner join needs a match on both sides, so rows with no partner disappear.
- A left join keeps every row of the left table, a right join every row of the right table, and a full join both.
- A kept row with no partner gets `NULL` in the other table's fields.
- In a chain of joins, an inner join later in the chain can drop the rows that an outer join kept.
- `IS NULL` finds the rows with a missing value, and `UNION` puts two results together.

## Grouping rows

So far every result row came from one row, or from one pair of rows. Some questions are about **many rows together**: what is the average grade of each student? How many courses did each one take?

### GROUP BY step by step

Think of a pile of receipts. To know how much you spent in each shop, you sort the receipts into piles, one pile for each shop, and then add up each pile. You end with one number for each shop.

`GROUP BY` does the same. It unites the records that share the value of a field into a group, and computes something over another field of each group: a count, a sum, an average. Each group becomes **one row** of the result.

The query for the average grade of each student:

```sql
SELECT Students.Name, AVG(StudentsCourses.Grade)
FROM (Students INNER JOIN StudentsCourses ON Students.Id = StudentsCourses.StudId)
     INNER JOIN Courses ON StudentsCourses.CourseId = Courses.Id
GROUP BY Students.Id

```

Follow it in three steps.

**Step 1: the join.** The `FROM` part is the join from before, so it gives the same four rows.

| Students.Id | Name | Courses.Name | Grade |
| --- | --- | --- | --- |
| 17 | Dina | infi | 70 |
| 17 | Dina | spl | 90 |
| 89 | Danny | infi | 80 |
| 89 | Danny | spl | 85 |

**Step 2: the piles.** `GROUP BY Students.Id` puts the rows with the same student id into one group.

| Group | Rows in the group | Grades in the group |
| --- | --- | --- |
| Students.Id = 17 | Dina infi, Dina spl | 70, 90 |
| Students.Id = 89 | Danny infi, Danny spl | 80, 85 |

**Step 3: one row for each group.** `AVG` computes the average of the grades in each group: (70 + 90) / 2 = 80, and (80 + 85) / 2 = 82.5.

| Students.Name | AVG(Grade) |
| --- | --- |
| Dina | 80 |
| Danny | 82.5 |

A function such as `AVG`, which turns the many values of a group into one value, is called an **aggregate**.

### The five aggregates

The same four joined rows, with the same two groups, answer five different questions. Only the aggregate changes.

| Question | Aggregate | Result |
| --- | --- | --- |
| The average grade of each student | `AVG(StudentsCourses.Grade)` | Danny 82.5, Dina 80 |
| The lowest grade of each student | `MIN(StudentsCourses.Grade)` | Danny 80, Dina 70 |
| The highest grade of each student | `MAX(StudentsCourses.Grade)` | Danny 85, Dina 90 |
| The number of courses each student took | `COUNT(StudentsCourses.Grade)` | Danny 2, Dina 2 |
| The total credit points each student earned in courses | `SUM(Courses.NAKAZ)` | Danny 8, Dina 8 |

The last line shows why the query joins `Courses` as well: the credit points are a field of the course.

### WHERE comes before GROUP BY

A `WHERE` part filters the rows **before** they are grouped, so it is written before `GROUP BY`. This query sums the credit points, counting only the courses that the student passed.

```sql
SELECT Students.Name, SUM(Courses.NAKAZ)
FROM (Students INNER JOIN StudentsCourses ON Students.Id = StudentsCourses.StudId)
     INNER JOIN Courses ON StudentsCourses.CourseId = Courses.Id
WHERE StudentsCourses.Grade > 55
GROUP BY Students.Id

```

In our data all four grades are above 55, so nothing is filtered, and each student gets 4 + 4 = 8.

To see the order at work, imagine the condition were `Grade > 75`. The row `Dina infi 70` is removed first. Then the groups are built from the three rows that are left:

| Group | Rows left in the group | SUM(NAKAZ) |
| --- | --- | --- |
| Dina | spl (90) | 4 |
| Danny | infi (80), spl (85) | 8 |

**With no `GROUP BY` at all,** an aggregate runs over all the rows together, as one big group, and gives one row. `SELECT COUNT(*), AVG(Grade) FROM StudentsCourses` gives 4 and 81.25. `COUNT(*)` counts records.

:::check id=chk-db-group
A join gives five rows: three for the student Noa and two for the student Omer. The query ends with `GROUP BY` on the student's id, and selects `COUNT(*)`.

The result has {{=2|5|1}} rows, and Noa's count is {{=3|5|2}}.

Each group becomes one row, and there is one group for each student. `COUNT(*)` counts the rows inside each group.
:::

### DISTINCT

`DISTINCT` keeps only one appearance of identical records in the query's result. It compares **whole result rows**, not one chosen field as `GROUP BY` does.

This query asks which students have a grade. It joins `Students` with `StudentsCourses`, so a student appears once for each of their grades.

```sql
SELECT Students.Id, Students.Name
FROM Students INNER JOIN StudentsCourses ON Students.Id = StudentsCourses.StudId

```

| Id | Name |
| --- | --- |
| 17 | Dina |
| 17 | Dina |
| 89 | Danny |
| 89 | Danny |

With `SELECT DISTINCT Students.Id, Students.Name`, the identical rows are united, and the same query returns two rows:

| Id | Name |
| --- | --- |
| 17 | Dina |
| 89 | Danny |

### Recap: grouping

- `GROUP BY` puts the rows that share a value into groups, and each group becomes one result row.
- An aggregate (`AVG`, `MIN`, `MAX`, `COUNT`, `SUM`) turns the values of a group into one value.
- `WHERE` filters rows before the grouping, so it is written before `GROUP BY`.
- With no `GROUP BY`, an aggregate runs over all the rows and gives one row.
- `DISTINCT` removes result rows that are completely identical.

## An application that manages data in a database

The first half of the chapter was about the database itself. The second half is about a **program** that uses one. It designs a general pattern for managing data in a database, and an application that uses the pattern.

The application is written in Python. It reaches the database in SQL, through Python's `sqlite3` library. So first, a few words about the language.

### A short introduction to Python

Python differs from Java and C++ in a few ways that matter for reading the code below.

- **It is an interpreted (script) language.** An interpreter reads the code and runs it line by line. No compiled file is run, so it is less efficient, and errors show up only at run time.
- **It is dynamic.** You do not declare types. A variable has the type of the value it holds now: `x = 3`, and then `x = 'abc'`.
- **It is strongly typed.** As in Java, you can only run operations that the value's type supports. A type error is found at run time.
- **It is object-oriented.** It has classes, objects on the heap, inheritance, and automatic cleanup. A method receives its object as a first parameter called `self`, and the constructor is named `__init__`.
- **Code is organized in modules.** A source file ends in `.py` and is called a module. `import` loads one. The system variable `__name__` lets a module avoid running its `main` function when it is only imported.
- **It has many libraries,** including `sqlite3` for databases.

Here is a small class, to show the syntax. Indentation marks the blocks, and there are no braces.

```python
class Student:
    def __init__(self, id, name):     # the constructor
        self.id = id                  # creates the field id
        self.name = name

s = Student(17, 'Dina')               # no "new"
print(s.name)                         # Dina
```

Three more pieces of syntax appear in this chapter.

```python
row = (17, 'Dina')                    # a tuple: a fixed list of values
s = Student(*row)                     # the same as Student(17, 'Dina')
names = [r[1] for r in [row]]         # a list built by a loop: ['Dina']
```

The star in `Student(*row)` **unpacks** the tuple: its values become the arguments of the call, in order. The last line is a **list comprehension**: it builds a new list by computing `r[1]` for every `r` in another list.

### The application: an auto-grader

The application grades programming assignments automatically. It has three parts.

- **The database** holds the students, the assignments (with each one's expected output), and the grades.
- **A folder** holds the submitted files. Each file is named after the student's id, and defines a function `run_assignment()`.
- **The program** runs each submission, compares its result with the expected output, gives 100 or 0, and stores the grade.

The database has three tables. Notice that `grades` is a junction table between students and assignments, and that its primary key is the pair.

```sql
CREATE TABLE students    (id INT PRIMARY KEY, name TEXT NOT NULL);
CREATE TABLE assignments (num INT PRIMARY KEY, expected_output TEXT NOT NULL);
CREATE TABLE grades      (student_id INT NOT NULL,
                          assignment_num INT NOT NULL,
                          grade INT NOT NULL,
                          FOREIGN KEY(student_id) REFERENCES students(id),
                          FOREIGN KEY(assignment_num) REFERENCES assignments(num),
                          PRIMARY KEY (student_id, assignment_num));
```

The program is developed in four versions. Each one works, and each one has a main weakness that the next one fixes.

| Version | The idea | What was painful before it |
| --- | --- | --- |
| 1 | Everything in one place | (the starting point) |
| 2 | A separate persistence layer | SQL and logic were mixed |
| 3 | DTOs, DAOs, and a repository | The layer knew only today's needs |
| 4 | One generic DAO | The DAOs were nearly identical copies |

## Version 1: everything in one place

The first version is the shortest program that does the job. First it opens a connection to the database, and defines a function that stores one grade.

```python
import sqlite3
_conn = sqlite3.connect('grades.db')

def insert_grade(student_id, assignment_num, grade):
    _conn.execute("INSERT INTO grades (student_id, assignment_num, grade) VALUES (?, ?, ?)",
                  [student_id, assignment_num, grade])
```

A **connection** runs SQL. Look at the three `?` marks: they are placeholders for the values. The values themselves are passed separately, in a list, and the library puts each one in its place.

The grading function reads the expected output of the assignment, and then runs every submission in the folder.

```python
def grade(assignments_dir, assignment_num):
    cur = _conn.cursor()
    cur.execute("SELECT expected_output FROM assignments WHERE num = ?", [assignment_num])
    expected = cur.fetchone()[0]

    for filename in os.listdir(assignments_dir):
        (student_id, ext) = os.path.splitext(filename)     # '1111.py' -> ('1111', '.py')
        code = imp.load_source('test', assignments_dir + '/' + filename)
        grade = 100 if code.run_assignment() == expected else 0
        insert_grade(student_id, assignment_num, grade)
```

Two things in it are new.

A **cursor** runs a query and holds its result. `fetchone()` returns the next row as a tuple, and `fetchall()` returns all the rows as a list of tuples. Here the query asks for one field of one row, so `fetchone()` returns a tuple with one value, and `[0]` takes that value out.

**`imp.load_source`** loads a Python file as a module, so that its `run_assignment` function can be called.

Follow one run. The expected output of assignment 1 is `'Main'`, and the folder holds three files.

| File | `run_assignment()` returns | Equal to `'Main'`? | Row added to `grades` |
| --- | --- | --- | --- |
| `1111.py` | `'Main'` | yes | 1111, 1, 100 |
| `2222.py` | `'main'` | no | 2222, 1, 0 |
| `3333.py` | `'Main'` | yes | 3333, 1, 100 |

The comparison is exact, so `'main'` with a small letter gets 0.

**The weakness:** the SQL and the grading logic are mixed together. The function `grade` knows how to grade, and it also knows the names of the tables and the columns. Changing one means editing code that also holds the other, and neither can be reused alone.

## Version 2: a separate persistence layer

The fix is a separation. Think of a shop with a storeroom. The sellers in front do not walk among the shelves. They ask the storeroom worker for an item by name, and only that worker knows where things are.

Move every SQL statement into one class in its own file, `persistence.py`. This class is the **persistence layer**. The grading file only calls its methods.

```python
# persistence.py
class _PersistenceLayer:
    def __init__(self):
        self._conn = sqlite3.connect('grades.db')

    def get_assignment_expected_output(self, num):
        c = self._conn.cursor()
        c.execute("SELECT expected_output FROM assignments WHERE num = ?", [num])
        return c.fetchone()[0]

    def insert_grade(self, student_id, assignment_num, grade): ...

psl = _PersistenceLayer()      # the single instance (a singleton)
```

The grading logic now calls `psl.get_assignment_expected_output(assignment_num)` and `psl.insert_grade(...)`. It holds no SQL at all.

Two conventions appear here. The leading underscore in `_PersistenceLayer` marks the class as private. And the file creates one object, `psl`, which everyone uses. A class with one shared object is a **singleton**.

**The weakness:** the layer offers exactly what the grading code needs today, and nothing more. Look at the name `get_assignment_expected_output`: it returns one field of one table. If the logic later needs another field of an assignment, the layer needs another method. Every new need of the logic means a change in the layer.

:::check id=chk-db-layer
In version 2, where is the text of the `SELECT` statement written?

- [ ] In the grading function, next to the loop over the files
- [x] In a method of the persistence layer class
- [ ] In the database file `grades.db`

All the SQL moved into `_PersistenceLayer`. The grading function calls a method by name, and does not know which tables exist.
:::

## Version 3: DTOs, DAOs, and a repository

The fix is to make the layer general. Instead of methods that return single fields, let it move **whole records** between the database and the program. The logic asks for an assignment and gets the whole assignment, as an object. Then it takes whichever field it needs.

Done this way, the persistence layer is a design pattern with three kinds of objects. Think of an office that keeps paper forms in an archive.

- **A DTO (Data Transfer Object)** is the form. It is a plain object that represents one record of a table. It is the agreed data structure between the database and the application.
- **A DAO (Data Access Object)** is the clerk of one drawer. It holds the methods that store and retrieve the DTOs of **one table**.
- **A repository** is the front desk. It holds the connection, one DAO for each table, and the methods that are not about a single table.

### The DTO: one record as an object

By convention, a DTO named `Abc` represents the table `abcs`, and its fields have the names of the table's columns. A DTO holds **all** the columns of its table. The auto-grader has three tables, so it has three DTOs.

```python
class Student:
    def __init__(self, id, name):
        self.id = id
        self.name = name

class Assignment:
    def __init__(self, num, expected_output):
        self.num = num
        self.expected_output = expected_output

class Grade:
    def __init__(self, student_id, assignment_num, grade):
        self.student_id = student_id
        self.assignment_num = assignment_num
        self.grade = grade
```

A DTO has fields and a constructor, and nothing else. It has no SQL and no logic. Compare `Grade` with the table `grades`: the same three names, in the same order.

### The DAO: the SQL of one table

A DAO turns a DTO into an `INSERT`, and turns the result of a `SELECT` back into DTOs. By convention, the DAO of the table `abcs` is named `_Abcs`. Here is the DAO of `students`. Look at what goes in and what comes out of each method.

```python
class _Students:
    def __init__(self, conn):
        self._conn = conn

    def insert(self, student):
        self._conn.execute("INSERT INTO students (id, name) VALUES (?, ?)",
                           [student.id, student.name])

    def find(self, student_id):
        c = self._conn.cursor()
        c.execute("SELECT id, name FROM students WHERE id = ?", [student_id])
        return Student(*c.fetchone())       # the row's values become the constructor's arguments
```

`insert` receives a `Student` object, and takes its fields apart into the list of values. `find` does the opposite: `fetchone()` returns a row as a tuple, such as `(17, 'Dina')`, and `Student(*...)` unpacks it into the constructor. The logic outside never sees a row or a tuple, only `Student` objects.

`_Assignments` and `_Grades` look the same, with their own tables and fields. A DAO gets only the operations that the application needs. `_Grades` also returns all the grades, and updates one grade after an appeal:

```python
    def find_all(self):
        c = self._conn.cursor()
        all = c.execute("SELECT student_id, assignment_num, grade FROM grades").fetchall()
        return [Grade(*row) for row in all]

    def update(self, grade):
        self._conn.execute("UPDATE grades SET grade = (?) WHERE student_id = (?) AND assignment_num = (?)",
                           [grade.grade, grade.student_id, grade.assignment_num])
```

`find_all` builds one `Grade` for every row. `update` finds the row by its whole primary key, the student and the assignment, and changes its grade.

### One record, there and back

Follow a single grade through the layer: student 1111 got 100 in assignment 1. The logic stores it with `insert`, and later reads it back with `find_all`.

| Step | Where | What the grade looks like |
| --- | --- | --- |
| 1 | The grading logic | A `Grade` object: `student_id` 1111, `assignment_num` 1, `grade` 100 |
| 2 | `insert` of the DAO | The list `[1111, 1, 100]`, next to an `INSERT` with three `?` |
| 3 | The database | One row of the table `grades`: 1111, 1, 100 |
| 4 | `find_all` of the DAO | The tuple `(1111, 1, 100)`, one item of the list from `fetchall()` |
| 5 | Back in the logic | A new `Grade` object, built by `Grade(*row)`, with the same three values |

The object exists only in the program, and the row exists only in the database. The DAO is the one place that knows both forms and translates between them. The DTO is what crosses the border.

:::check id=chk-db-dto-dao
In the auto-grader, `Grade` is {{=a DTO|a DAO|the repository}}: it {{=holds the values of one row|runs the SQL of one table|holds the connection}}.

`_Grades` is {{=a DAO|a DTO|the repository}}: it {{=runs the SQL of one table|holds the values of one row|creates all the tables}}.

A DTO is plain data, one object for one row. A DAO is the code that moves those objects into one table and out of it.
:::

### The repository: one front desk

The repository ties the DAOs together. It opens the one connection, gives it to each DAO, and creates the tables.

```python
class _Repository:
    def __init__(self):
        self._conn = sqlite3.connect('grades.db')
        self.students = _Students(self._conn)
        self.assignments = _Assignments(self._conn)
        self.grades = _Grades(self._conn)

    def _close(self):
        self._conn.commit()
        self._conn.close()

    def create_tables(self):
        self._conn.executescript("""
            CREATE TABLE students (id INT PRIMARY KEY, name TEXT NOT NULL);
            ...
        """)

repo = _Repository()               # the repository singleton
atexit.register(repo._close)       # commit and close when the program ends
```

Two library calls are new. **`executescript`** runs several SQL statements written in one string. **`atexit.register`** registers a function to run when the program ends, so the changes are committed and the connection is closed without the logic having to remember it.

Like `psl` in version 2, `repo` is a singleton. The grading logic now reads like plain object code:

```python
expected = repo.assignments.find(assignment_num).expected_output
...
repo.grades.insert(Grade(student_id, assignment_num, grade))
```

The first line shows the fix for the weakness of version 2. `find` returns the whole `Assignment`, and the logic picks the field it wants. If tomorrow it needs another field, the layer does not change.

### A query that spans tables

Suppose the program must print each grade with the student's name. The name is in `students`, and the grade is in `grades`.

A first idea is to stay with the DAOs: read all the grades, and call `repo.students.find` once for every grade. It works, but it sends one query for each grade. One join does the whole job in one query, and is more efficient.

The join belongs to no single table, so it belongs to no DAO. **A query that spans tables belongs on the repository.** Its rows also fit no DTO, because they mix columns of two tables. So define a class that matches the returned columns:

```python
class StudentGrade:                # one row of the join's result
    def __init__(self, name, assignment_num, grade):
        self.name = name
        self.assignment_num = assignment_num
        self.grade = grade
```

The method itself is written inside `_Repository`. It runs the join, and builds one `StudentGrade` for every row.

```python
    # a method of _Repository
    def get_grades_with_names(self):
        all = self._conn.cursor().execute("""
            SELECT s.name, g.assignment_num, g.grade
            FROM grades g JOIN students s ON g.student_id = s.id""").fetchall()
        return [StudentGrade(*row) for row in all]
```

### Where does a piece of code go

Three questions place any piece of code.

- **You see an SQL command.** It is not part of the program's logic. It belongs in the persistence layer.
- **It involves only one table** (an `UPDATE` of grades). Most likely it belongs in the DAO of that table.
- **It has a `JOIN`, or it creates the tables.** Most likely it belongs in the repository.

**The weakness of version 3:** the three DAO classes are almost identical. `_Students`, `_Assignments`, and `_Grades` do the same things, and only the table names and the field names differ. A fourth table would mean a fourth copy.

### Recap: the three roles

- A DTO is a plain object that holds one row of one table, with all its columns.
- A DAO holds the SQL of one table. DTOs go in, and DTOs come out.
- The repository holds the connection and the DAOs, creates the tables, and runs the queries that span several tables.
- The logic works only with objects. No SQL appears outside the persistence layer.

## Version 4: one generic DAO

The three DAOs are copies with different names. So write the DAO **once**, for any DTO class, and let it work out the names by itself.

### Three naming rules

A generic DAO can only guess the names if the names follow fixed rules. There are three.

- **The table's name** is the DTO class's name in lower case plus `s` (`Student` → `students`).
- **The table's columns** have the same names as the DTO's fields.
- **The DTO's constructor** takes all the fields as arguments.

With those rules, the DAO can build its SQL from the DTO itself. It receives the DTO class as an argument, and computes the table's name from the class's name.

```python
class Dao:
    def __init__(self, dto_type, conn):
        self._conn = conn
        self._dto_type = dto_type
        self._table_name = dto_type.__name__.lower() + 's'
```

For `Dao(Student, conn)`, `dto_type.__name__` is the text `'Student'`, so the table name is `'students'`.

### A generic insert

`insert` must write an `INSERT` for an object it knows nothing about. It reads the object's fields with `vars()`, which returns a dictionary of field names and values.

```python
    def insert(self, dto):
        fields = vars(dto)                         # {'id': 3, 'name': 'danny'}
        columns = ','.join(fields.keys())          # 'id,name'
        qmarks = ','.join(['?'] * len(fields))     # '?,?'
        self._conn.execute('INSERT INTO {} ({}) VALUES ({})'
                           .format(self._table_name, columns, qmarks),
                           list(fields.values()))
```

Follow `insert(Student(3, 'danny'))`, line by line.

| Line | Value |
| --- | --- |
| `fields` | `{'id': 3, 'name': 'danny'}` |
| `columns` | `'id,name'` |
| `qmarks` | `'?,?'` |
| The statement after `format` | `INSERT INTO students (id,name) VALUES (?,?)` |
| The list of values | `[3, 'danny']` |

The result is exactly the statement that `_Students.insert` wrote by hand in version 3. The same code, given a `Grade`, writes an `INSERT` into `grades` with three columns.

### A generic find

`find` builds a `WHERE` from keyword arguments. The `**` operator collects them into a dictionary of column and value, so a call such as `find(id=17)` arrives as `{'id': 17}`.

```python
    def find(self, **keyvals):                     # find(id=17)
        where = ' AND '.join([col + '=?' for col in keyvals.keys()])
        c = self._conn.cursor()
        c.execute('SELECT * FROM {} WHERE {}'.format(self._table_name, where),
                  list(keyvals.values()))
        return orm(c, self._dto_type)
```

Two calls show what it builds.

| Call | The statement | The values |
| --- | --- | --- |
| `assignments.find(num=1)` | `SELECT * FROM assignments WHERE num=?` | `[1]` |
| `grades.find(student_id=1111, assignment_num=1)` | `SELECT * FROM grades WHERE student_id=? AND assignment_num=?` | `[1111, 1]` |

`find_all`, `update`, and `delete` are built in the same way. One thing changed for the caller: `find` now returns a **list** of DTOs, because the conditions may fit many rows. So the logic writes `repo.assignments.find(num=1)[0]`.

### From rows back to objects: orm

The last line of `find` calls `orm` (object-relational mapping). It turns the rows of the last query into DTOs.

There is one difficulty. The query is `SELECT *`, so the columns come in the table's order. That order may differ from the order of the constructor's arguments. So `orm` matches them **by name**.

```python
def row_map(row, col_mapping, dto_type):
    ctor_args = [row[idx] for idx in col_mapping]          # the row's values, in constructor order
    return dto_type(*ctor_args)

def orm(cursor, dto_type):
    args = inspect.getargspec(dto_type.__init__).args[1:]  # the constructor's arguments, without self
    col_names = [column[0] for column in cursor.description]   # the column names of the last query
    col_mapping = [col_names.index(arg) for arg in args]   # where each argument sits in a row
    return [row_map(row, col_mapping, dto_type) for row in cursor.fetchall()]
```

`col_mapping` has one entry for each constructor argument, in the constructor's order. Each entry is the index of that argument's column in the row.

Follow it for `Assignment(num, expected_output)`, on a table whose columns happen to be stored in the opposite order: `expected_output`, then `num`. The row is `('Main', 1)`.

| Name | Value | Meaning |
| --- | --- | --- |
| `args` | `['num', 'expected_output']` | The constructor's order |
| `col_names` | `['expected_output', 'num']` | The row's order |
| `col_mapping` | `[1, 0]` | `num` sits at index 1 of the row, `expected_output` at index 0 |
| `ctor_args` | `[1, 'Main']` | The row's values, reordered |
| The call | `Assignment(1, 'Main')` | The correct object |

Without the mapping, the call would be `Assignment('Main', 1)`, and the two fields would be swapped.

### What is left to write

The repository now needs only one line for each table:

```python
self.students = Dao(Student, self._conn)
self.assignments = Dao(Assignment, self._conn)
self.grades = Dao(Grade, self._conn)
```

A fourth table costs one DTO class and one such line.

**The remaining weakness:** every table still needs a DTO class written by hand. The classes could be generated from the database itself, which describes its own tables and columns (`SELECT TABLE_NAME, COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS`). The notes leave that as an exercise.

:::check id=chk-db-generic
A generic `Dao` is created with `Dao(Grade, conn)`. Which table does it read and write?

- [ ] `Grade`
- [x] `grades`
- [ ] `grade`

The table's name is the class's name in lower case, plus `s`. That is the first naming rule, and it is why the DTO classes and the tables must be named consistently.
:::

### Recap: the generic DAO

- Three naming rules connect a DTO class to its table: the table's name, the columns' names, and the constructor's arguments.
- `insert` reads the object's fields with `vars()` and builds the `INSERT` from them.
- `find` builds the `WHERE` from keyword arguments, and returns a list of DTOs.
- `orm` matches the columns of a row to the constructor's arguments by name, through `col_mapping`.

## What we learned

**Why a database.** Memory is erased when the process ends, and plain files leave retrieval, updates, concurrency, transactions, and security to you. A DBMS is a run-time environment for data that handles all of them.

**The relational model.** Data lives in tables. A primary key identifies each row, and a foreign key points at a row of another table. A class becomes a table, an object field becomes a foreign key, and a many-to-many list becomes a junction table.

**SQL.** `CREATE TABLE` defines a table and its constraints. `INSERT`, `UPDATE`, and `DELETE` change the data, and the database rejects whatever breaks a constraint. `SELECT ... FROM ... WHERE` retrieves data.

**Joins.** A join pairs the rows of two tables whose fields match, along a foreign key. An inner join keeps only the pairs. An outer join also keeps the rows with no partner, and fills the gap with `NULL`.

**Grouping.** `GROUP BY` folds the rows that share a value into one row, and an aggregate computes one value for each group. `WHERE` runs before the grouping.

**The persistence layer.** All the SQL of a program sits in one layer. A DTO is one row as an object, a DAO holds the SQL of one table, and the repository holds the connection, the DAOs, and the queries that span tables. With fixed naming rules, one generic DAO serves every table.

| I need to... | Use |
| --- | --- |
| Identify each row of a table | A primary key |
| Point from one table at a row of another | A foreign key |
| Store a many-to-many relation | A junction table whose key is the pair |
| Change or remove only some rows | `UPDATE` or `DELETE` with a `WHERE` |
| Combine rows of two tables | `JOIN ... ON` along the foreign key |
| Keep rows that have no partner | `LEFT`, `RIGHT`, or `FULL` join |
| Find rows with a missing value | `IS NULL` |
| Compute one value for each group | `GROUP BY` with `AVG`, `MIN`, `MAX`, `COUNT`, or `SUM` |
| Remove identical result rows | `SELECT DISTINCT` |
| Carry one row through the program | A DTO |
| Store and retrieve the rows of one table | A DAO |
| Run a query over several tables | A method of the repository |

- **Next:** [Course review](topic:course-review) goes over the main topics and the design patterns of the whole course.

## Practice

:::problem id=prac-db-why title="A bakery that saves its orders in files" source="materials/notes/lecture-notes.pdf" kind=exercise solution_origin=derived
A bakery has a program for its orders. Every order is an object in memory. When an order is closed, the program serializes the object and writes it to its own file on disk, so the folder holds thousands of small files. Two cash registers run the program at the same time, on the same folder.

:::check id=prac-db-why-q1
Which of these problems does the bakery's design have?

- [x] Finding all the orders of one customer means opening every file
- [x] The two cash registers need locks, written by hand, to share the files safely
- [ ] The orders are erased when the program ends
- [x] If the program fails in the middle of a payment, nothing returns the files to their earlier state

- **The orders survive.** They are on disk, and only data in memory is erased when the process ends.
- **Retrieval, concurrency, and transactions** are exactly what plain files leave to the programmer.
:::

:::check id=prac-db-why-q2
The bakery moves to a DBMS.

A DBMS is {{=a run-time environment for data|a faster kind of file|a programming language}}.

The program now sends its requests to it in {{=SQL|Java serialization|the file system's commands}}.

After the move, searching, locking, and transactions are done by {{=the DBMS|the bakery's own code|the operating system's file system}}.

- A database management system sits between the program and the disk, and offers one interface for all the work on the data.
- SQL is that interface, and every relational DBMS supports it.
:::
:::

:::problem id=prac-model-tables title="From library classes to tables" source="materials/notes/lecture-notes.pdf" kind=exercise solution_origin=derived
A library program has three classes, and its data must move to a relational database.

- **A book** stands on exactly one shelf. A shelf holds many books.
- **A book** was borrowed by many members over time, and a member borrows many books.

```java
class Shelf {
    int id;
    int floor;
}

class Member {
    int id;
    String name;
}

class Book {
    int id;
    String title;
    Shelf shelf;
    List<Member> readers;
}
```

:::check id=prac-model-tables-q1
The database gets a table for books, one for shelves, and one for members.

The field `shelf` becomes {{=a foreign key column in the books table|a copy of the shelf's floor in every book row|one more table}}.

The field `readers` becomes {{=one more table, with a book id and a member id in each row|a text column that lists the members' ids|a foreign key column in the books table}}.

- **One object** (one-to-many) is a foreign key on the "many" side: each book row holds the id of its shelf.
- **A list in a many-to-many relation** is a junction table. A single column has room for one value only.
:::

:::check id=prac-model-tables-q2
The junction table has two columns, `book_id` and `member_id`. What is its primary key?

- [ ] `book_id` alone
- [ ] `member_id` alone
- [x] The pair of the two columns together

- **`book_id` alone** would allow each book to have only one reader.
- **`member_id` alone** would allow each member to borrow only one book.
- **The pair** is different in every row, and each of its two columns is also a foreign key.
:::
:::

:::problem id=ps12-foreign-key title="A teaching assistant's foreign key" source="materials/sessions/ps-12.pptx" kind=exercise solution_origin=derived
A course stores its teaching assistants and its practical sessions in two tables.

- **A teaching assistant** has an id number that identifies them, a name, and office hours.
- **A practical session** has a group number that identifies it, the teaching assistant who runs it, a location, and a time.
- **One teaching assistant** may run several sessions.
- **The declarations** are left as `???`: the questions decide them.

```sql
CREATE TABLE TEACHING_ASSISTANTS (
  ID          ???,
  Name        ???,
  OfficeHours ???
);
CREATE TABLE PRACTICAL_SESSIONS (
  GroupNum    ???,
  TA_ID       ???,   -- the teaching assistant who runs the session
  Location    ???,
  Time        ???
);
```

The data so far. The database enforces foreign keys.

```text
TEACHING_ASSISTANTS      PRACTICAL_SESSIONS
ID  Name                 GroupNum  TA_ID
1   Shaked               11        1
2   Matan                12        1
3   Yair
```

:::check id=ps12-foreign-key-q1
`TA_ID` is a {{=foreign key|primary key|unique column}}, because its value must {{=match the ID of an existing assistant|be different in every row|never be empty}}.

- A foreign key points at the key of a row in another table.
- `TA_ID` is not unique: groups 11 and 12 both have `TA_ID` 1.
:::

:::check id=ps12-foreign-key-q3
Each new session is tried on its own, on the data shown. Which one does the **foreign key** reject?

- [ ] Group 13 with assistant 3, location and time empty
- [ ] Group 11 with assistant 2
- [x] Group 14 with assistant 8
- [ ] Group 15 with assistant 1

- No teaching assistant has `ID` 8, so the foreign key rejects group 14.
- Group 11 is rejected too, but by the primary key: it already exists.
- The other two are fine. Empty values are allowed, and one assistant may run several sessions.
:::

:::

:::problem id=prac-sql-constraints title="Which gym statement fails?" source="materials/lectures/lecture-13-persistence.pptx" kind=exercise solution_origin=derived
A gym keeps its membership plans and its members. The database enforces foreign keys.

```sql
CREATE TABLE plans (id INTEGER PRIMARY KEY,
                    name TEXT UNIQUE NOT NULL,
                    monthly_fee INTEGER);

CREATE TABLE members (id INTEGER PRIMARY KEY,
                      name TEXT NOT NULL,
                      email TEXT UNIQUE,
                      plan_id INTEGER,
                      FOREIGN KEY (plan_id) REFERENCES plans(id));
```

```text
plans                      members
id  name   monthly_fee     id  name  email          plan_id
1   basic  120             10  Noa   noa@mail.com   1
2   gold   200             11  Omer  omer@mail.com  2
                           12  Tal   NULL           2
```

:::check id=prac-sql-constraints-q1
Each new member is tried on its own, on the data shown. Which inserts fail?

- [x] Adi, on plan 3
- [ ] Lior, on plan 1, with no email
- [x] A member with no name
- [ ] A second member called Noa, with a new email
- [x] Ziv, using Omer's email

- Plan 3 does not exist, so the foreign key fails. The name is `NOT NULL`, and email is `UNIQUE`.
- An empty email is allowed, and two empty values do not count as equal.
- Names are not `UNIQUE`.
:::

:::check id=prac-sql-constraints-q2
Each statement is tried on its own, on the data shown.

`UPDATE members SET email = 'team@gym.com'` {{=fails|succeeds}}, because of {{=UNIQUE on email|NOT NULL on name|the foreign key on plan_id}}.

`UPDATE members SET email = NULL` {{=succeeds, and no member has an email now|fails, because of UNIQUE on email|changes only the row of Tal}}.

`UPDATE members SET plan_id = 3` {{=fails, because no plan has id 3|succeeds, and every member is now on plan 3|changes only the row of Noa}}.

- **An `UPDATE` with no `WHERE` changes every row.** Three members with the same email break `UNIQUE`. Adding `WHERE id = 12` would change only Tal, and succeed.
- **Null for everyone is allowed.** `UNIQUE` forbids two equal values, and missing values do not count as equal. `email` is also not `NOT NULL`.
- **The foreign key is checked on updates too.** Every `plan_id` must be the id of an existing plan, and there is no plan 3.
:::
:::

:::problem id=prac-sql-select-where title="Queries on one table of shelter animals" source="materials/notes/lecture-notes.pdf" kind=exercise solution_origin=derived
An animal shelter keeps one table.

```sql
CREATE TABLE animals (id INTEGER PRIMARY KEY,
                      name TEXT NOT NULL,
                      kind TEXT NOT NULL,
                      age INTEGER);
```

```text
animals
id  name   kind    age
1   Luna   cat     2
2   Rex    dog     7
3   Lola   cat     5
4   Max    dog     1
5   Lenny  rabbit  3
```

:::check id=prac-sql-select-where-q1
`SELECT name FROM animals WHERE kind = 'cat'` returns {{=2|3|5}} rows, and each row has {{=1 column|4 columns|2 columns}}.

`SELECT * FROM animals WHERE name LIKE 'L%'` returns {{=3|2|5}} rows.

- **The `WHERE` chooses the rows.** Two animals are cats: Luna and Lola.
- **The list after `SELECT` chooses the columns.** Only `name` was asked for.
- **`'L%'` means "starts with L":** Luna, Lola, and Lenny.
:::

:::check id=prac-sql-select-where-q2
What does `SELECT id, name FROM animals` return?

- [ ] One animal, with all four columns
- [x] All five animals, with two of the four columns
- [ ] All five animals, with all four columns

- **No `WHERE`** means that no row is filtered out, so all five animals appear.
- **Choosing columns** is called projection. Choosing rows, with `WHERE`, is called selection.
:::
:::

:::problem id=prac-sql-join-steps title="Joining passengers, bookings, and flights" source="materials/lectures/lecture-13-persistence.pptx" kind=exercise solution_origin=derived
An airline keeps passengers, flights, and one booking row for each seat a passenger bought.

```sql
CREATE TABLE passengers (id INTEGER PRIMARY KEY,
                         name TEXT NOT NULL,
                         country TEXT);

CREATE TABLE flights (id INTEGER PRIMARY KEY,
                      dest TEXT NOT NULL);

CREATE TABLE bookings (passenger_id INTEGER REFERENCES passengers(id),
                       flight_id INTEGER REFERENCES flights(id),
                       price INTEGER,
                       PRIMARY KEY (passenger_id, flight_id));
```

```text
passengers            flights       bookings
id  name  country     id  dest      passenger_id  flight_id  price
1   Maya  IL          10  Rome      1             10         220
2   Liam  UK          11  Paris     1             11         300
3   Sara  IL          12  Tokyo     2             10         250
4   Ziv   IL                        3             11         280
                                    2             11         310
```

- **Ziv** has no booking, and nobody booked the flight to **Tokyo**.

Three queries try to list each passenger's name, the destination of each flight they booked, and the price.

```sql
-- Query A
SELECT passengers.name, flights.dest, bookings.price
FROM (passengers INNER JOIN bookings ON passengers.id = bookings.passenger_id)
     INNER JOIN flights ON bookings.passenger_id = flights.id

-- Query B
SELECT passengers.name, flights.dest, bookings.price
FROM passengers, flights, bookings

-- Query C
SELECT passengers.name, flights.dest, bookings.price
FROM (passengers INNER JOIN bookings ON passengers.id = bookings.passenger_id)
     INNER JOIN flights ON bookings.flight_id = flights.id
```

:::check id=prac-sql-join-steps-q1
What makes a query return exactly the real bookings, with the right passenger and flight?

- [ ] Matching each passenger's id with a flight's id
- [ ] Listing the three tables, with no matching condition
- [x] Matching each booking to its passenger and to its flight

- A join follows the foreign keys, here the two that `bookings` holds.
- With no condition you get every combination of rows.
- Passenger ids and flight ids mean different things.
:::

:::check id=prac-sql-join-steps-q2
Query B returns {{=60|5|12}} rows. Query C returns {{=5|60|4}} rows. Query A returns {{=0|5|60}} rows.

In the result of Query C, Ziv {{=does not appear|appears once, with nulls|appears in every row}}, and Tokyo {{=does not appear|appears once, with nulls|appears in every row}}.

- **Query B:** 4 passengers, times 3 flights, times 5 bookings, is 60.
- **Query C:** one row for each booking, so 5.
- **Query A:** the passenger ids are 1 to 4 and the flight ids are 10 to 12, so no pair is equal, and nothing is returned.
- **Ziv and Tokyo** match no booking, and an inner join keeps only matched rows. A `LEFT JOIN` from `passengers` would keep Ziv, with nulls.
:::
:::

:::problem id=ps12-join title="Joining a session and a teaching assistant" source="materials/sessions/ps-12.pptx" kind=exercise solution_origin=derived
A course keeps its teaching assistants and its practical sessions in two tables.

```sql
CREATE TABLE TEACHING_ASSISTANTS (
  ID INTEGER PRIMARY KEY,
  Name TEXT NOT NULL,
  OfficeHours TEXT
);
CREATE TABLE PRACTICAL_SESSIONS (
  GroupNum INTEGER PRIMARY KEY,
  TA_ID INTEGER REFERENCES TEACHING_ASSISTANTS(ID),
  Location TEXT,
  Time TEXT
);
```

```text
TEACHING_ASSISTANTS      PRACTICAL_SESSIONS
ID  Name                 GroupNum  TA_ID  Location  Time
1   Shaked               11        1      Room 90   Sun 12-14
2   Matan                12        1      Room 34   Tue 10-12
3   Yair                 13        NULL   Room 28   Wed 16-18
```

- **Shaked** runs two groups. **Matan and Yair** run none.
- **Group 13** has no teaching assistant yet, so its `TA_ID` is null.

:::check id=ps12-join-q1
You want every practical session that has a teaching assistant, with the assistant's name, and no other session. Which join does this?

- [ ] A left join that keeps every session
- [ ] A query on both tables with no matching condition
- [x] An inner join matching `TA_ID` with the assistant's `ID`

- An inner join keeps only matched pairs: groups 11 and 12.
- A left join also returns group 13, with an empty name.
- With no condition, every session pairs with every assistant: 9 rows.
:::

:::check id=ps12-join-q2
`TEACHING_ASSISTANTS ta LEFT JOIN PRACTICAL_SESSIONS ps ON ps.TA_ID = ta.ID` returns {{=4|3|2}} rows.

In Matan's row, `GroupNum`, `Location`, and `Time` are {{=all null|copied from group 13|copied from group 11}}.

To get only the matched pairs, with no nulls anywhere, change `LEFT JOIN` to {{=INNER JOIN|RIGHT JOIN|FULL JOIN}}.

- **A left join keeps every row of the left table.** Shaked matches two sessions, so he gives two rows. Matan and Yair match nothing, so each gives one row, with nulls on the session side.
- **Group 13 does not appear.** Its `TA_ID` is null, and null matches no `ID`.
- **An inner join** keeps only matched pairs, so the assistants with no session disappear. A right join or a full join would bring in group 13, with a null `Name`.
:::

:::

:::problem id=prac-sql-outer-join title="Authors with no books, and a book with no author" source="materials/notes/lecture-notes.pdf" kind=exercise solution_origin=derived
A publisher keeps its authors and its books.

```sql
CREATE TABLE authors (id INTEGER PRIMARY KEY,
                      name TEXT NOT NULL);

CREATE TABLE books (id INTEGER PRIMARY KEY,
                    title TEXT NOT NULL,
                    author_id INTEGER REFERENCES authors(id));
```

```text
authors        books
id  name       id  title  author_id
1   Amos       10  Dunes  1
2   Dalia      11  Maps   1
3   Etgar      12  Salt   3
               13  Anon   NULL
```

- **Dalia** has no book. The book **Anon** has no author yet, so its `author_id` is null.

The query:

```sql
SELECT authors.name, books.title
FROM authors LEFT JOIN books ON authors.id = books.author_id
```

:::check id=prac-sql-outer-join-q1
The query returns {{=4|3|5}} rows. In Dalia's row, the title is {{=NULL|Anon|an empty row is not created}}. The book Anon {{=does not appear|appears with a null name|appears next to Dalia}}.

With `FULL JOIN` in place of `LEFT JOIN`, the query returns {{=5|4|12}} rows.

- **Three matched pairs:** Amos with Dunes, Amos with Maps, Etgar with Salt.
- **The left join adds Dalia,** who has no partner, with `NULL` as the title. That makes 4.
- **Anon is on the right side,** and a left join does not keep unmatched rows of the right table. A full join keeps them too, so it adds one more row: a null name with Anon.
:::

:::check id=prac-sql-outer-join-q2
The line `WHERE books.title IS NULL` is added at the end of the query. What does it return now?

- [x] Only Dalia: the authors who have no book
- [ ] Only the book Anon
- [ ] Nothing, because no title in `books` is null

- **The `WHERE` runs on the joined rows.** The only joined row with a null title is the one the left join made for Dalia.
- **In the table `books` itself** every title has a value. The null exists only in the result of the join.
:::
:::

:::problem id=exam-15a-q4 title="The BigApple schema" source="materials/exams/exam-2015-a.pdf" kind=exam solution_origin=source
The phone company BigApple stores data about its customers and the actions they perform on their phones.

- **Each customer:** a name, a phone number, a joining date, and links to family members, who are also BigApple customers.
- **Each action** of a customer is stored with its date. The kinds of action are: sending a message to a number, receiving a message from a number, calling a number, and a missed call from a number.
- **Part A:** define a data model for this information.
- **Part B:** write an SQL query that returns the messages received by the family members of Ringo Starr.

Here is a simple model that fits. A row of `Relatives` says that the customer `FamilyMember` is a relative of the customer `Subscriber`.

```sql
CREATE TABLE Subscribers (PhoneNumber INTEGER PRIMARY KEY,
                          Name VARCHAR(30),
                          SubscriptionDate DATE);

CREATE TABLE Relatives (Subscriber INTEGER REFERENCES Subscribers(PhoneNumber),
                        FamilyMember INTEGER REFERENCES Subscribers(PhoneNumber),
                        PRIMARY KEY (Subscriber, FamilyMember));

CREATE TABLE Activities (ID INTEGER PRIMARY KEY,
                         Subscriber INTEGER REFERENCES Subscribers(PhoneNumber),
                         Date DATE,
                         Type VARCHAR(30),     -- for example 'Message Received'
                         Content VARCHAR(200));
```

:::check id=exam-15a-q4-q1
Which of these are true about a good design for Part A?

- [x] The family links get their own table, `Relatives`, because one customer may have many relatives
- [ ] One field on `Subscribers` that holds the list of all the relatives' numbers would be an equally good design
- [x] A row of `Relatives` holds only the two phone numbers, not a second copy of the relative's name and date
- [ ] The family members of a customer can be found without `Relatives`, as the customers with the same family name
- [x] Each action points at its customer with the field `Subscriber`. The customer's row does not point at the actions

- **A list is one more table.** A list of relatives squeezed into one field cannot be joined.
- **No repeated data.** Copying the relative's details into `Relatives`, or the customer's details into every action, stores the same data twice.
- **A shared family name** does not identify relatives. Two unrelated customers may share a name, and relatives may have different names.
:::

:::check id=exam-15a-q4-q3
In what order should the query of Part B connect the tables?

- [ ] Ringo's row, then `Relatives`, then Ringo's own activities
- [ ] Ringo's row, then straight to his activities
- [x] Ringo's row, then `Relatives`, then each relative's activities

- The path goes through each relative's number to that relative's actions.
- Skipping `Relatives` returns Ringo's own messages, which is not what was asked.
:::

:::

:::problem id=exam-16a-q4 title="Abbey Road tapes" source="materials/exams/exam-2016-a.pdf" kind=exam solution_origin=source
The Abbey Road studios in London want to organize their archive of recording tapes in a relational database.

- **A tape** has a date, a song, the band's name, a list of the participants in the recording, and a take number. A song is usually recorded many times, each try is a "take", and each tape holds one take.
- **The participants** have different roles: players (one player may play several instruments in the same recording), singers, and recording technicians.
- **Part A:** define a data model for the archive.
- **Part B:** write an SQL query that returns the take numbers and the songs in which Billy Preston took part as a keyboard player, in the Beatles' recordings of January 1969, sorted by date in ascending order.

Here is a model with three tables that fits. A row of `Participants` is one person in one role.

```sql
CREATE TABLE Tapes (Id INTEGER PRIMARY KEY,
                    Song VARCHAR(30),
                    Take INTEGER,
                    Band VARCHAR(30),
                    Date DATE);            -- stored as text such as '1969-01-27'

CREATE TABLE Participants (Id INTEGER PRIMARY KEY,
                           Name VARCHAR(30),
                           Role VARCHAR(30));   -- for example 'Keyboards'

CREATE TABLE TapeParticipants (TapeId INTEGER REFERENCES Tapes(Id),
                               ParticipantId INTEGER REFERENCES Participants(Id),
                               PRIMARY KEY (TapeId, ParticipantId));
```

:::check id=exam-16a-q4-q1
Which of these are true about this model?

- [x] `TapeParticipants` is a junction table: a tape has many participants, and a participant is on many tapes
- [x] The primary key of `TapeParticipants` is the pair of its two fields, and each of them is a foreign key
- [ ] The list of participants could be kept as one text field of `Tapes` and still be joined to `Participants`
- [x] A player who plays two instruments on a tape has two rows in `Participants`, one for each role, and both are linked to the tape

- **A list in a class becomes one more table.** The list of participants of a tape is the table `TapeParticipants`.
- **Its two fields** point at the tape and at the participant, and the pair identifies a row.
- **One row of `Participants` holds one role.** So Billy Preston as `'Keyboards'` and Billy Preston as a singer are two rows, with different ids.
:::

:::check id=exam-16a-q4-q3
The query of Part B needs each tape with its participants. How should it connect `Tapes` to `Participants`?

- [ ] Match the tape's band name with the participant's name
- [x] Go through `TapeParticipants`, matching each id to its own table
- [ ] Go through `TapeParticipants`, matching tape ids with participant ids

- `TapeParticipants` links a tape to each of its participants.
- A band's name is not a person's name.
- A tape id and a participant id are unrelated numbers.
:::

:::

:::problem id=exam-18a-q4 title="A question bank" source="materials/exams/exam-2018-a.pdf" kind=exam solution_origin=source
A trivia league plays every year, in two rounds: round A and round B. Over the years it has collected many questions, and it wants to organize them in a relational database.

- **Each question** has its text.
- **Each year,** a question that is asked in round A has a question that is asked in its place in round B.
- **The rule:** a question may come back in different years, but it is never asked twice in the same year.

The tables are given, and the task is to choose the two primary keys. A row of `questions2years` says: in `year`, question A was asked in round A, and question B took its place in round B. A row of `scores` holds the average score that the players got on a question in a year.

```sql
CREATE TABLE questions (
    id                INT     PRIMARY KEY,
    text              TEXT    NOT NULL
);
CREATE TABLE questions2years (
    question_id_A     INT     NOT NULL,
    question_id_B     INT     NOT NULL,
    year              INT     NOT NULL,
    FOREIGN KEY(question_id_A) REFERENCES questions(id),
    FOREIGN KEY(question_id_B) REFERENCES questions(id),
    PRIMARY KEY (___________________)
);
CREATE TABLE scores (
    question_id       INT     NOT NULL,
    score             INT     NOT NULL,
    year              INT     NOT NULL,
    FOREIGN KEY(question_id) REFERENCES questions(id),
    PRIMARY KEY (______________)
);
```

:::check id=exam-18a-q4-q1
The primary key of `questions2years` is {{=the two questions and the year|the two questions only|no key at all}}.

The primary key of `scores` is {{=the question and the year|the question and the score|no key at all}}.

- Every table must have a primary key.
- The same pair of questions may return in another year.
- A question has one average score per year, so the score is not part of the key.
:::

:::check id=exam-18a-q4-q3
You want the texts of the round B questions that replaced weak round A questions of 2018 (average score below 56). Which plan works?

- [ ] Find low scores, and return those same questions' texts
- [ ] Check the round B question's score, and return its text
- [x] Check the round A question's score, and return the round B text

- Two different questions are involved: one for the score, one for the text.
- `questions2years` is what links them.
:::

:::

:::problem id=prac-sql-group title="Counting deliveries with GROUP BY" source="materials/lectures/lecture-13-persistence.pptx" kind=exercise solution_origin=derived
A restaurant keeps its couriers and one row for each delivery, with the tip the courier got.

```sql
CREATE TABLE couriers (id INTEGER PRIMARY KEY,
                       name TEXT NOT NULL);

CREATE TABLE deliveries (id INTEGER PRIMARY KEY,
                         courier_id INTEGER REFERENCES couriers(id),
                         zone TEXT NOT NULL,
                         tip INTEGER NOT NULL);
```

```text
couriers       deliveries
id  name       id  courier_id  zone   tip
1   Gil        1   1           north  10
2   Rona       2   1           south  20
3   Paz        3   1           north  30
               4   2           north  20
               5   2           south  50
```

- **Paz** has made no delivery yet.

The query:

```sql
SELECT couriers.name, COUNT(deliveries.id)
FROM couriers INNER JOIN deliveries ON couriers.id = deliveries.courier_id
GROUP BY couriers.id
```

:::check id=prac-sql-group-q1
The query returns Gil with {{=3|5|1}} and Rona with {{=2|5|1}}. Paz {{=does not appear|appears with 0|appears with null}}.

- **`GROUP BY couriers.id`** makes one result row for each courier, and `COUNT` counts the rows in each group.
- **Paz** has no delivery rows, so the inner join drops Paz before any grouping happens.
:::

:::check id=prac-sql-group-q2
You want the average tip of each zone. What should the rows be grouped by?

- [ ] By courier
- [ ] No grouping at all
- [x] By zone

- Group by what you want one row for: `north` gives 20, `south` gives 35.
- Grouping by courier mixes the zones.
- With no grouping you get one average, 26.
:::

:::

:::problem id=prac-sql-where-group title="Cinema tickets: a filter before the groups" source="materials/notes/lecture-notes.pdf" kind=exercise solution_origin=derived
A cinema keeps one row for each ticket it sold.

```sql
CREATE TABLE tickets (id INTEGER PRIMARY KEY,
                      hall TEXT NOT NULL,
                      price INTEGER NOT NULL);
```

```text
tickets
id  hall   price
1   red    40
2   red    60
3   blue   30
4   blue   50
5   blue   70
6   green  20
```

The query:

```sql
SELECT hall, COUNT(*), SUM(price)
FROM tickets
WHERE price >= 40
GROUP BY hall
```

:::check id=prac-sql-where-group-q1
The query returns {{=2|3|6}} rows.

In the row of the hall `blue`, the count is {{=2|3|5}} and the sum is {{=120|150|70}}.

The hall `green` {{=does not appear|appears with a count of 0|appears with a sum of 20}}.

- **`WHERE` runs first.** It removes the tickets of 30 and 20, and four rows are left: red 40, red 60, blue 50, blue 70.
- **Then the groups are built** from those four rows: `red` with 2 tickets and 100, `blue` with 2 tickets and 120.
- **`green`** lost its only ticket to the filter, so it has no group at all.
:::

:::check id=prac-sql-where-group-q2
A second query has no `WHERE` and no `GROUP BY`: `SELECT COUNT(*), AVG(price) FROM tickets`.

It returns {{=one row|six rows|three rows}}, with the count {{=6|3|1}} and the average {{=45|40|50}}.

- **With no `GROUP BY`,** the aggregates run over all the rows together, as one group, and give one row.
- **The six prices** add up to 270, and 270 / 6 = 45.
:::
:::

:::problem id=prac-sql-distinct title="Which customers have ordered?" source="materials/notes/lecture-notes.pdf" kind=exercise solution_origin=derived
An online shop keeps its customers and their orders.

```sql
CREATE TABLE customers (id INTEGER PRIMARY KEY,
                        name TEXT NOT NULL);

CREATE TABLE orders (id INTEGER PRIMARY KEY,
                     customer_id INTEGER REFERENCES customers(id),
                     total INTEGER NOT NULL);
```

```text
customers      orders
id  name       id   customer_id  total
1   Hila       100  1            50
2   Ido        101  1            80
3   Shir       102  2            30
               103  1            20
```

The query lists the customers who have ordered something:

```sql
SELECT customers.id, customers.name
FROM customers INNER JOIN orders ON customers.id = orders.customer_id
```

:::check id=prac-sql-distinct-q1
The query returns {{=4|2|3}} rows, and Hila appears in {{=3|1|4}} of them.

With `SELECT DISTINCT` in place of `SELECT`, it returns {{=2|3|4}} rows.

- **The join makes one row for each order,** so there are 4 rows, and Hila has three orders.
- **`DISTINCT` unites identical result rows.** The three rows `1 Hila` become one.
- **Shir** never ordered, so the inner join does not return her in either version.
:::

:::check id=prac-sql-distinct-q2
What does `DISTINCT` compare, to decide that two rows are the same?

- [ ] Only the first column of the result
- [x] The whole result row: every selected column must be equal
- [ ] The rows of `orders`, before the join

- **`DISTINCT` works on the result,** after the join and the choice of columns.
- **If the query also selected the order's total,** Hila's three rows would differ, and all of them would stay.
:::
:::

:::problem id=prac-py-layers title="A parking garage script with SQL inside" source="materials/notes/lecture-notes.pdf" kind=exercise solution_origin=derived
A parking garage charges each car when it leaves. The whole program is one Python file.

```sql
CREATE TABLE lots (id INTEGER PRIMARY KEY, rate INTEGER NOT NULL);
CREATE TABLE payments (plate TEXT NOT NULL, fee INTEGER NOT NULL);
```

```python
import sqlite3
_conn = sqlite3.connect('garage.db')

def charge(plate, hours):
    cur = _conn.cursor()
    cur.execute("SELECT rate FROM lots WHERE id = ?", [1])
    rate = cur.fetchone()[0]

    fee = rate * hours
    if hours > 24:
        fee = fee * 2                 # a long stay costs double

    _conn.execute("INSERT INTO payments (plate, fee) VALUES (?, ?)", [plate, fee])
```

:::check id=prac-py-layers-q1
What is the main weakness of this design?

- [ ] It passes the values separately, through `?` marks
- [x] The pricing rule and the SQL are mixed in one function
- [ ] It opens a connection to the database

- **Two different jobs live in `charge`:** deciding the fee, and knowing the tables and columns of the database.
- **A change in one** (a new pricing rule, or a renamed column) means editing code that also holds the other, and neither can be reused alone.
- **The `?` marks** are the normal way to pass values to a statement.
:::

:::check id=prac-py-layers-q2
The program is rewritten with a separate persistence layer.

The two SQL statements move to {{=a class in its own file|the function that calls charge|the table lots}}.

`charge` keeps {{=the fee calculation, and calls methods of that class|the SELECT, and gives up only the INSERT|nothing: it is deleted}}.

The whole program uses one shared object of that class, which makes it {{=a singleton|a DTO|a cursor}}.

- **The persistence layer** holds every SQL statement. The logic calls it by method names and holds no SQL.
- **One shared object** for everyone is the singleton pattern.
:::
:::

:::problem id=ps13-dto-dao title="A vet clinic's DTOs and DAOs" source="materials/sessions/ps-13.pptx" kind=exercise solution_origin=derived
A vet clinic keeps its data in SQLite, behind a persistence layer made of three kinds of classes.

- **DTO (data transfer object):** a plain object that holds one row of a table. It has no SQL.
- **DAO (data access object):** runs the SQL of one table. It takes DTOs and returns DTOs.
- **Repository:** holds the connection and the DAOs, plus any work that spans several tables.

```sql
CREATE TABLE owners (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
CREATE TABLE pets   (id INTEGER PRIMARY KEY, name TEXT NOT NULL,
                     owner_id INTEGER REFERENCES owners(id));
CREATE TABLE visits (pet_id INTEGER REFERENCES pets(id), day TEXT, fee INTEGER NOT NULL,
                     PRIMARY KEY (pet_id, day));
```

```python
import sqlite3

class Owner:
    def __init__(self, id, name):
        self.id = id
        self.name = name

class Pet:
    def __init__(self, id, name, owner_id):
        self.id = id
        self.name = name
        self.owner_id = owner_id

class Visit:
    def __init__(self, pet_id, day, fee):
        self.pet_id = pet_id
        self.day = day
        self.fee = fee

class _Pets:
    def __init__(self, conn):
        self._conn = conn

    def find(self, pet_id):
        c = self._conn.cursor()
        c.execute("SELECT id, name, owner_id FROM pets WHERE id = ?", [pet_id])
        return Pet(*c.fetchone())

class _Owners:      # written the same way for the owners table
    ...

class _Visits:      # written the same way for the visits table
    ...

class _Repository:
    def __init__(self):
        self._conn = sqlite3.connect('clinic.db')
        self.owners = _Owners(self._conn)
        self.pets = _Pets(self._conn)
        self.visits = _Visits(self._conn)

    def create_tables(self): ...      # runs the three CREATE TABLE statements

repo = _Repository()
```

The `pets` table holds the row of Loki: `(7, 'Loki', 2)`.

:::check id=ps13-dto-dao-q1
`Visit` is a {{=DTO|DAO|repository}}, and `_Visits` is a {{=DAO|DTO|repository}}.

The clinic's logic receives the row of Loki as {{=a Pet object|a tuple of three values|a cursor}}.

- **`Visit`** only stores the three values of one row, so it is a DTO.
- **`_Visits`** runs the SQL of the `visits` table, so it is a DAO.
- **The logic never sees rows.** `_Pets.find` turns the row into a `Pet` before returning it.
:::

:::check id=ps13-dto-dao-q2
The clinic wants a report: every visit, with the pet's name and the owner's name. Where does the method that runs this query belong?

- [ ] On `_Visits`, because every row of the report is one visit
- [x] On `_Repository`, because the query joins three tables
- [ ] On `Visit`, because that class already holds the day and the fee

- **A DAO works on exactly one table.** This query joins `visits`, `pets`, and `owners`, so it fits no single DAO.
- **The repository** is the place for work that spans several tables.
- **A DTO** holds data only. It never runs a query.
:::

:::

:::problem id=prac-py-record-trip title="One novel, from an object to a row and back" source="materials/notes/lecture-notes.pdf" kind=exercise solution_origin=derived
A bookshop keeps its novels in one table, behind a DTO and a DAO.

```sql
CREATE TABLE novels (isbn INTEGER PRIMARY KEY, title TEXT NOT NULL, pages INTEGER);
```

```python
class Novel:                                  # the DTO
    def __init__(self, isbn, title, pages):
        self.isbn = isbn
        self.title = title
        self.pages = pages

class _Novels:                                # the DAO
    def __init__(self, conn):
        self._conn = conn

    def insert(self, novel):
        self._conn.execute("INSERT INTO novels (isbn, title, pages) VALUES (?, ?, ?)",
                           [novel.isbn, novel.title, novel.pages])

    def find(self, isbn):
        c = self._conn.cursor()
        c.execute("SELECT isbn, title, pages FROM novels WHERE isbn = ?", [isbn])
        return Novel(*c.fetchone())
```

The shop's logic holds a `_Novels` object called `novels`, and runs these two lines:

```python
novels.insert(Novel(42, 'Dune', 600))
b = novels.find(42)
```

:::check id=prac-py-record-trip-q1
In `insert`, the three `?` marks are filled with {{=42, 'Dune' and 600|the Novel object itself|the words isbn, title and pages}}.

After `insert`, the database holds the novel as {{=one row of the table novels|a Novel object saved on disk|a file named 42}}.

- **The DAO takes the object apart.** It reads the three fields, and passes them as a list of values next to the statement.
- **The database knows nothing about Python objects.** It holds rows of values.
:::

:::check id=prac-py-record-trip-q2
In `find`, `c.fetchone()` returns {{=the tuple (42, 'Dune', 600)|a Novel object|a list of all the novels}}.

The star in `Novel(*c.fetchone())` {{=passes the three values as three separate arguments|passes the whole tuple as the first argument|multiplies the values}}.

`b` is {{=a new Novel object with the same three values|the very same object that was inserted|a tuple}}.

- **A cursor returns rows as tuples.** `fetchone()` returns the next row.
- **The star unpacks the tuple,** so the call is `Novel(42, 'Dune', 600)`.
- **The object that was inserted is not stored anywhere.** Only its values were, and `find` builds a new object from them.
:::
:::

:::problem id=exam-17a-q4 title="A glasses shop" source="materials/exams/exam-2017-a.pdf" kind=exam solution_origin=source
Write a persistence layer for an online glasses shop. It must support these needs:

- **Adding glasses to the stock:** each pair of glasses has a model number and a price (a whole number).
- **Registering a new customer:** a name and an id number.
- **A purchase:** the customer gives their id number and the model number. The shop issues a receipt with the purchase details and a unique receipt number, which the shop supplies.
- **A price inquiry:** print the price of a given model.
- **A receipts report:** print all the receipts that were issued.

The task is to write a function that creates the tables, the DTO classes, and a DAO for each DTO, written by hand (not the generic DAO). A DAO needs only the operations that the shop's needs require. Here is a solution, with `...` in the place that a question asks about.

```python
def create_tables(conn):
    conn.executescript("""
        CREATE TABLE products (
            type INT PRIMARY KEY,
            price INT);
        CREATE TABLE customers (
            name TEXT NOT NULL,
            id INT PRIMARY KEY);
        CREATE TABLE receipts (
            customer_id INT,
            product_type INT,
            num INT PRIMARY KEY,
            FOREIGN KEY(customer_id) REFERENCES customers(id),
            FOREIGN KEY(product_type) REFERENCES products(type));
    """)

class Customer(object):
    def __init__(self, name, id):
        self.name = name
        self.id = id

class Product(object):
    def __init__(self, type, price):
        self.type = type
        self.price = price

class Receipt(object):
    def __init__(self, num, customer_id, product_type):
        self.num = num
        self.customer_id = customer_id
        self.product_type = product_type

class Customers(object):
    def __init__(self, conn):
        self._conn = conn

    def insert(self, c):
        self._conn.execute("INSERT INTO customers (name, id) VALUES (?,?)", [c.name, c.id])

class Products(object):
    def __init__(self, conn):
        self._conn = conn

    def insert(self, p):
        self._conn.execute("INSERT INTO products (type, price) VALUES (?,?)", [p.type, p.price])

    def find(self, type):
        r = self._conn.cursor().execute(
            "SELECT type, price FROM products WHERE type = ?", [type]).fetchone()
        return Product(*r)

class Receipts(object):
    def __init__(self, conn):
        self._conn = conn

    def insert(self, r):
        self._conn.execute(
            "INSERT INTO receipts (num, customer_id, product_type) VALUES (?,?,?)",
            [r.num, r.customer_id, r.product_type])

    def find_all(self):
        all = self._conn.cursor().execute(
            "SELECT num, customer_id, product_type FROM receipts").fetchall()
        return ...
```

:::check id=exam-17a-q4-q1
Match each need of the shop to the DAO method that serves it.

A price inquiry: {{=Products.find|Receipts.find_all|Customers.insert}}.

A purchase: {{=Receipts.insert|Products.insert|Products.find}}.

The receipts report: {{=Receipts.find_all|Receipts.insert|Products.find}}.

- **The price is a field of the product,** so the inquiry reads one row of `products` by its model number.
- **A purchase** creates a new receipt, which is a new row of `receipts`.
- **The report** reads every row of `receipts`.
:::

:::check id=exam-17a-q4-q2
`fetchall()` returns a list of rows from `receipts`. What should `find_all` return?

- [ ] One `Receipt` built from the whole list
- [x] A list with one `Receipt` for each row
- [ ] The first three rows, as one `Receipt`

- Each row is a tuple of three values, one for each field of the DTO.
- So every row becomes its own object.
:::

:::

:::problem id=exam-17b-q4 title="Garage jobs" source="materials/exams/exam-2017-b.pdf" kind=exam solution_origin=derived
Write a persistence layer for a garage. It must support these needs:

- **Adding a new job:** each job has a car number, a description of the fault, and a job number, which the manager supplies.
- **Registering a new worker:** a name and an id number.
- **Assigning a worker to a job:** the manager gives the worker's id number and the job number, and also states that the job is not finished yet.
- **Finishing a job:** when a worker finishes one of the jobs assigned to them, they report the job number, and from that moment the job counts as done.
- **Jobs in progress:** print the numbers of all the jobs that are not finished yet.

The task is to write the `CREATE TABLE` commands, the DTO classes, and a DAO for each DTO, written by hand, with only the operations that the needs require. Here is one design that fits. In `finished`, 0 means not finished and 1 means finished.

```sql
CREATE TABLE jobs (
    num INT PRIMARY KEY,
    car_num INT NOT NULL,
    fault TEXT NOT NULL);
CREATE TABLE workers (
    id INT PRIMARY KEY,
    name TEXT NOT NULL);
CREATE TABLE assignments (
    worker_id INT NOT NULL,
    job_num INT NOT NULL,
    finished INT NOT NULL,
    FOREIGN KEY(worker_id) REFERENCES workers(id),
    FOREIGN KEY(job_num) REFERENCES jobs(num),
    PRIMARY KEY (worker_id, job_num));
```

```python
class Assignment(object):
    def __init__(self, worker_id, job_num, finished):
        self.worker_id = worker_id
        self.job_num = job_num
        self.finished = finished

class Assignments(object):
    def __init__(self, conn):
        self._conn = conn

    def insert(self, a):
        self._conn.execute(
            "INSERT INTO assignments (worker_id, job_num, finished) VALUES (?,?,?)",
            [a.worker_id, a.job_num, a.finished])

    def finish(self, job_num): ...          # marks the job as done

    def find_unfinished(self): ...          # the numbers of the jobs in progress
```

:::check id=exam-17b-q4-q1
`assignments` is an object of the DAO class `Assignments`. The manager assigns worker 7 to job 4.

The new row is inserted with `finished` set to {{=0|1|None}}.

Later, `finish(4)` runs an {{=UPDATE|DELETE|INSERT}} statement.

- The job is not finished yet, and the field cannot be left empty.
- Finishing a job changes a row that already exists.
:::

:::check id=exam-17b-q4-q2
How does `find_unfinished` get the numbers of the jobs in progress?

- [ ] Search `jobs` for rows marked as not finished
- [ ] Search `assignments` for rows marked as finished
- [x] Search `assignments` for rows marked as not finished

- The field `finished` is in `assignments`, not in `jobs`.
- `assignments` already holds the job number, so no join is needed.
:::

:::

:::problem id=exam-19a-q4 title="An Airbnb persistence layer" source="materials/exams/exam-2019-a.pdf" kind=exam solution_origin=source
Airbnb asks for a persistence layer. It must support this information:

- **Users:** some only rent properties, some are hosts, and some are both. Each user has a serial number `id`.
- **Properties:** each property has a serial number `property_id`, a single host, a price per night, and a description. A user may be the host of several properties.
- **Rentals:** a rental has a guest, a property (and so its host), a check-in date, and a check-out date.
- **Recommendations:** at the end of each rental, the host writes a recommendation on the guest, and the guest writes one on the host, about that property.

A programmer wrote the tables but forgot all the keys. Part A is to complete them, so that the database is defined efficiently.

```sql
CREATE TABLE Users (
    id               INT     PRIMARY KEY,
    name             TEXT    NOT NULL
);
CREATE TABLE Properties (
    property_id      INT     PRIMARY KEY,
    host_id          INT     NOT NULL,
    description      TEXT    NOT NULL,
    price_per_night  INT     NOT NULL,
    FOREIGN KEY(??) REFERENCES ??
);
CREATE TABLE Rentals (
    user_id          INT     NOT NULL,    -- the guest
    property_id      INT     NOT NULL,
    check_in         DATE    NOT NULL,
    check_out        DATE    NOT NULL,
    rec_on_host      TEXT,
    rec_on_guest     TEXT,
    FOREIGN KEY(??) REFERENCES ??,
    FOREIGN KEY(??) REFERENCES ??,
    PRIMARY KEY(??)
);
```

:::check id=exam-19a-q4-q1
Complete the keys of Part A.

`host_id` in `Properties` points at {{=a user|a property|a rental}}.

A row of `Rentals` points at {{=its guest and its property|its guest and its host|its property only}}.

The primary key of `Rentals` is {{=the property and the check-in date|the property alone|the guest and the property}}.

- A host is a user. The host of a rental is known from its property.
- The property alone would allow only one rental ever.
- Guest and property would stop a guest from returning.
:::

:::check id=exam-19a-q4-q3
Part C: for a given property, return what its guests recommended, with each guest's name and check-out date. Which plan is right?

- [x] Join rentals to the guest, and skip empty recommendations
- [ ] Join rentals to the property's host, and skip empty recommendations
- [ ] Join rentals to the guest, and keep every rental

- The name wanted is the guest's, found through `user_id`.
- Going through `host_id` gives the host's name, which is a different person.
- Rentals with no recommendation must be filtered out.
:::

:::

:::problem id=exam-20a-q4 title="A Netflix persistence layer" source="materials/exams/exam-2020-a.pdf" kind=exam solution_origin=source
Netflix asks for a persistence layer that follows its users and the movies they watch.

- **Users** have only an `id` and a `name`.
- **Movies** have an `id`, a `name`, a `description`, and may belong to categories (more than one is possible): Action, Drama, Romance, or kids. A movie also has a rating: an average `score` and the number of users who scored it, `num_scorers`.
- **A movie watch** is defined by the user, the movie, and the date. At the end of a watch, the user may give the movie a score from 1 to 10 and add a free-text `review`.
- **Assume** that a user does not watch the same movie more than once on the same day.

A programmer wrote the tables but forgot all the keys. Part A is to complete them.

```sql
CREATE TABLE Users (
    id            INT    ??,
    name          TEXT   NOT NULL
);
CREATE TABLE Movies (
    id            INT    ??,
    name          TEXT   NOT NULL,
    description   TEXT,
    isAction      BOOL   NOT NULL,
    isRomance     BOOL   NOT NULL,
    isDrama       BOOL   NOT NULL,
    isKids        BOOL   NOT NULL,
    score         FLOAT  NOT NULL,
    num_scorers   INT    NOT NULL
);
CREATE TABLE Movie_watches (
    user_id       INT    NOT NULL,
    movie_id      INT    NOT NULL,
    date          DATE   NOT NULL,
    score         INT,
    review        TEXT,
    FOREIGN KEY(??) REFERENCES ??,
    FOREIGN KEY(??) REFERENCES ??,
    PRIMARY KEY(??)
);
```

:::check id=exam-20a-q4-q1
Complete the keys of Part A.

The `id` of `Users` and of `Movies` is {{=the primary key|a foreign key|an optional field}}.

A row of `Movie_watches` points at {{=a user and a movie|a user only|another watch}}.

Its primary key is {{=user, movie and date|user and movie|movie and date}}.

- Each user and movie is identified by its id.
- User and movie alone would forbid watching again another day.
- Movie and date alone would allow one viewer per day.
:::

:::check id=exam-20a-q4-q2
Part B: when a user starts a movie, a row is added to `Movie_watches`. At the end, the user may add a score and a review. Which of these are true about a correct persistence layer?

- [x] The DTO `Movie_watch` holds all five fields
- [ ] The DTO holds only the three fields known at the start
- [x] `insert` fills only user, movie and date
- [x] `update` finds the row by user, movie and date
- [ ] `update` can find the row by the movie alone

- A DTO represents a whole row. Writing only three fields is a common mistake.
- Score and review stay empty until the end.
- One row is identified by its whole primary key.
:::

:::

:::problem id=ps13-orm-find title="Mapping an album row onto a DTO" source="materials/sessions/ps-13.pptx" kind=exercise solution_origin=derived
A music app stores albums. Notice the order of the table's columns: `year` comes first.

```sql
CREATE TABLE albums (year INTEGER, title TEXT PRIMARY KEY, artist TEXT NOT NULL);
```

```python
class Album:                          # the DTO: one row of albums
    def __init__(self, title, artist, year):
        self.title = title
        self.artist = artist
        self.year = year

# generic: one row mapper for any DTO
def row_map(row, col_mapping, dto_type):
    ctor_args = [row[idx] for idx in col_mapping]
    return dto_type(*ctor_args)
```

- **ORM (object-relational mapping):** code that turns rows into objects. `row_map` is a small one.
- **`col_mapping`** has one entry for each constructor parameter, in the constructor's order. Each entry is the index in the row where that parameter's value sits.
- **`dto_type`** is the DTO class to build, for example `Album`.

:::check id=ps13-orm-find-q1
A query `SELECT title, artist, year FROM albums` gives the row `('Kind of Blue', 'Miles Davis', 1959)`.

To build the right `Album` from it, `col_mapping` is {{=[0, 1, 2]|[2, 0, 1]|[0]}}.

- **The row is already in constructor order:** title at index 0, artist at index 1, year at index 2.
- So `ctor_args` is the row itself, and the call is `Album('Kind of Blue', 'Miles Davis', 1959)`.
:::

:::check id=ps13-orm-find-q2
A query `SELECT * FROM albums` gives the row `(1959, 'Kind of Blue', 'Miles Davis')`, in the table's column order.

Which `col_mapping` builds the right `Album` from it?

- [ ] `[0, 1, 2]`, because the mapping follows the row from left to right
- [ ] `[2, 0, 1]`, because `year` moved from the end to the start
- [x] `[1, 2, 0]`, because the title is at index 1, the artist at 2, and the year at 0

- **Read the constructor, parameter by parameter.** `title` is at index 1 of the row, `artist` at index 2, and `year` at index 0. That gives `[1, 2, 0]`.
- **`[2, 0, 1]`** answers the opposite question: where each row value goes in the constructor. It builds an album whose title is `'Miles Davis'`.
- **`[0, 1, 2]`** passes the row unchanged, so the title becomes 1959.
:::
:::

:::problem id=prac-py-generic-dao title="One generic DAO for a zoo" source="materials/notes/lecture-notes.pdf" kind=exercise solution_origin=derived
A zoo's program uses one generic DAO class for all its tables. `conn` is an open `sqlite3` connection.

```python
class Keeper:                                  # a DTO
    def __init__(self, id, name, zone):
        self.id = id
        self.name = name
        self.zone = zone

class Dao:
    def __init__(self, dto_type, conn):
        self._conn = conn
        self._dto_type = dto_type
        self._table_name = dto_type.__name__.lower() + 's'

    def insert(self, dto):
        fields = vars(dto)
        columns = ','.join(fields.keys())
        qmarks = ','.join(['?'] * len(fields))
        self._conn.execute('INSERT INTO {} ({}) VALUES ({})'
                           .format(self._table_name, columns, qmarks),
                           list(fields.values()))

keepers = Dao(Keeper, conn)
keepers.insert(Keeper(4, 'Noga', 'birds'))
```

- **`vars(dto)`** returns a dictionary of the object's fields and their values. Here it is `{'id': 4, 'name': 'Noga', 'zone': 'birds'}`.
- **`dto_type.__name__`** is the name of the class, as text.

:::check id=prac-py-generic-dao-q1
The `insert` in the last line writes into the table {{=keepers|Keeper|keeper}}.

The statement it builds has {{=3|1|4}} question marks, and its list of columns is {{=id,name,zone|4,Noga,birds|keepers}}.

- **The table's name** is the class's name in lower case, plus `s`.
- **The columns** are the names of the object's fields, and there is one `?` for each field.
- **The values** 4, `'Noga'` and `'birds'` are passed separately, in a list.
:::

:::check id=prac-py-generic-dao-q2
What must be true for this generic `Dao` to work with a new DTO class and its table?

- [x] The table is named as the class, in lower case, plus `s`
- [x] The table's columns have the same names as the DTO's fields
- [ ] Every table has exactly three columns
- [ ] The DTO class holds the SQL of its own table

- **The DAO guesses the names.** It builds the SQL from the class's name and from the names of the fields, so both must match the database.
- **The number of columns is free:** the code counts the fields of whatever object it gets.
- **A DTO never holds SQL.** That is the whole point of having the DAO.
:::
:::
