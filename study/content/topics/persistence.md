---
id: persistence
title: Databases
blurb: "Why a database, the relational model, SQL queries and joins, and a Python persistence layer."
sources:
  - "materials/notes/lecture-notes.docx.pdf"
  - "materials/lectures/Chapter 13 - Persistance.pptx"
  - "materials/sessions/SPL_PS12.pptx"
  - "materials/sessions/SPL_PS13_PRES.pptx"
  - "materials/exams/15-a.pdf"
  - "materials/exams/15-a-solution.pdf"
  - "materials/exams/16-a.pdf"
  - "materials/exams/16-a-solution.pdf"
  - "materials/exams/16-b.pdf"
  - "materials/exams/16-b-solution.pdf"
  - "materials/exams/17-a.pdf"
  - "materials/exams/17-a-solution.pdf"
  - "materials/exams/17-b.pdf"
  - "materials/exams/17-b-solution.pdf"
  - "materials/exams/18-a.pdf"
  - "materials/exams/18-a-solution.pdf"
  - "materials/exams/18-b.pdf"
  - "materials/exams/18-b-solution.pdf"
  - "materials/exams/19-a.pdf"
  - "materials/exams/19-a-solution.pdf"
  - "materials/exams/19-b.pdf"
  - "materials/exams/19-b-solution.pdf"
  - "materials/exams/20-a.pdf"
  - "materials/exams/20-a-solution.pdf"
  - "materials/exams/20-b.pdf"
  - "materials/exams/20-b-solution.pdf"
---

This chapter shows how a program keeps its data after the process ends: in a database, managed by a dedicated run-time environment, and reached in SQL.

- **Why a database:** what a database management system gives you that process memory and plain files do not.
- **The relational model and SQL:** designing tables from classes, and writing the definitions, updates, and queries against them.
- **An application over a database:** a grading program in Python, refined step by step into a persistence layer of DTOs, DAOs, and a repository.

## Why a database

**The motivation:** a university keeps the data of its students, courses, and departments, with constraints such as prerequisite courses.

A usual program holds this data in objects in memory (`Student`, `Course`, `Department`). That has two drawbacks.

- **RAM is volatile.** When the process ends, or the power is cut, all the data is erased.
- **RAM is limited and expensive.** Many applications deal with data much larger than the RAM.

So keep the data on **disk**: it stays after the process ends, and a disk is far larger and cheaper.

**A first try:** serialize the objects to files, with methods such as `toFile(OutputStream)` and `fromFile(InputStream)` (see [The command-invocation server](topic:serialization)). Plain files have their own drawbacks.

- **Retrieving data:** finding the second-year computer-science students is slow when the objects are spread over files, and each one must be turned back into an object first.
- **Updating data:** adding a grade to a group of students is complex and not efficient.
- **Concurrency:** several processes that share the files need locks, managed by hand.
- **Transactions:** a series of operations where the failure of one returns the state to what it was before (withdrawing money from an ATM). Files give no such support.
- **Security:** permissions must be managed by hand.
- **No abstraction:** the code depends on the programming language, the file system, and the operating system.

So you need a **dedicated run-time environment** for data. It is called a **DataBase Management System (DBMS)**. Examples are MySQL, Microsoft SQL Server, Oracle, and SQLite.

- **Its layers:** access to disk and files, operations on data (adding, updating, deleting), retrieving data (running queries, optimizations), transaction management, and security.
- **This course** does not deal with how a DBMS is built (that belongs in the database course), only with how to use one: how to define the data model, and how to perform operations through it.

## The data model

A data model is an abstract description of information: the data, and the operations on it, with no dependence on how the data is stored.

- **A relational data model:** the information is organized in tables with fields, relations between them, and keys. This is the classic model, and the one this course uses.
- **A key-value data model (NoSQL):** one big table that maps a key to an object, like a `HashMap` on disk. It fits very large data. Examples: Redis, MongoDB, Berkeley DB.
- **An object-oriented data model:** the database holds objects that you retrieve by their properties (all the students whose `year` field is 2). An **ORM** (Object Relational Mapping) tool such as Hibernate gives the programmer this view of objects on disk.

### The relational model

In a relational data model, information is organized in **tables** (relations). The basic unit of information is a **record**: one row of a table.

- **A field** has a name and a type (`integer`), and may have more requirements. Its values may be required to be **unique** (`UNIQUE`): no two students have the same id number. It may be required to always have a value (`NOT NULL`): every student has a name.
- **A table** is a set of fields (the "students" table has an id number, a name, and so on).
- **A foreign key** is a constraint between tables: a field whose value must identify a record of another table. The field "department" in the "students" table must hold a department that exists in the "departments" table.
- **An index** on a field makes searching by that field efficient, like the index in the last pages of a book. Define one only on the fields you usually search by (like "student name").
- **Two kinds of constraints:** local ones on content (the type, uniqueness, not null), and ones between tables (foreign keys).

:::definition id=def-relational title="Principles of the relational model" source="materials/lectures/Chapter 13 - Persistance.pptx"

- **Table:** a table represents either a kind of entity or a relationship between entities. Each row is one record, and each column is one attribute.
- **Primary key (מפתח ראשי):** a column, or a set of columns, whose value is different in every row, so it identifies each row uniquely.
- **Foreign key (מפתח זר):** a column whose values must match a key in another table. It is the relational version of a pointer.
- **Referential integrity:** the database rejects any foreign-key value that does not match a row in the other table.
:::

The relational model has four kinds of **operations**: adding a record to a table, updating fields of a record, deleting a record, and retrieving data. Retrieval is built from:

- **selection:** choosing some of the records by a criterion (computer-science students). Part of the rows.
- **projection:** choosing some of the fields (only the students' names). Part of the columns.
- **operations on groups:** union, intersection, difference, Cartesian product.
- **join:** the central operation. It retrieves records from different tables under the constraint that certain fields match. In other words, selection + projection + cross product.

### Defining a relational model for data that needs storing

Given data that must be kept in a relational database, you must define a data model for it: a set of tables with fields, and the connections between them through keys. The rules follow object-oriented design.

```java
class Student {
    int id;
    String name, login;
    Department department;
    List<Course> courses;
}
```

1. **A class is a table.** The fields of the class are the fields of the table, with matching types. Where a field requires uniqueness, or a value, define it as `UNIQUE` or `NOT NULL`.
2. **A field of an "object" type is a foreign key.** The object gets its own table, and the current table holds a "pointer" to it. (Otherwise its fields would be stored again in every record.) The field it points at must be unique, usually the other table's primary key.
3. **A field that is a list or an array, in a many-to-many relation, is one more table.** This intermediate (junction) table maps a key of one table to a key of the other.
4. **Add an index to the fields that are central in retrieving data.** A foreign key is also an index, built in, since many queries are based on it.
5. **Every table must have a primary key:** a field, or a set of fields, that is unique, not null, and an index. So there is always one way to retrieve a record uniquely and efficiently.

For `Student`, rule 1 gives a table for students and one for courses.

```sql
CREATE TABLE Students (
  Id INTEGER PRIMARY KEY,
  Name TEXT NOT NULL
);

CREATE TABLE Courses (
  Id INTEGER PRIMARY KEY,
  Title TEXT NOT NULL
);
```

A student takes many courses, and a course has many students, so the list `courses` is N:M. Rule 3 gives a junction table. Each of its two fields is a foreign key, and the pair together is the primary key.

```sql
CREATE TABLE Enrollment (
  StudentId INTEGER REFERENCES Students(Id),
  CourseId INTEGER REFERENCES Courses(Id),
  PRIMARY KEY (StudentId, CourseId)
);

```

## SQL

SQL (Structured Query Language) is the interface between applications and a database management system.

- **It is generic:** every relational DBMS supports it, so an application does not depend on the system it works with. (Variants grew over the years. This course deals with classic SQL.)
- **It has two parts:** one that manages the structure of the database, and one that manages the data.

### Defining the data model (Data Definition Language)

The DDL creates, changes, and removes tables, keys, and indexes. Here is the university's data model.

A department has an id, a unique name, and a building. Its name gets an index, because queries look departments up by name.

```sql
CREATE TABLE Departments (Id INTEGER PRIMARY KEY,
                          Name VARCHAR(20) UNIQUE NOT NULL,
                          Building INTEGER);
CREATE INDEX idx_departments_name ON Departments(Name);
```

A student belongs to a department, so `DeptId` is a foreign key into `Departments`.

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

Students and courses are many-to-many, so a junction table holds one row per student, course, and year, with the grade. Its primary key is the three fields together.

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

**More DDL commands** remove a table or an index, and add or remove a column of an existing table.

```sql
DROP TABLE Students;
DROP INDEX idx_departments_name;
ALTER TABLE Students ADD COLUMN Email VARCHAR(50);
ALTER TABLE Students DROP COLUMN Email;
```

- **A schema** is a namespace that holds tables and their relations. One database may hold several, to separate subjects or permissions: `CREATE SCHEMA University;`, then `CREATE TABLE University.Faculty ...`, and `DROP SCHEMA University;` to remove it.

### Operations on data (Data Manipulation Language)

The DML adds, changes, deletes, and retrieves records.

**Adding records to a table:**

```sql
INSERT INTO Students(Id, Name, Login, DeptId) VALUES(17, 'Dina', 'din', 201)

```

This operation fails, because there is no department whose `Id` field is 201. So you must first define the departments:

```sql
INSERT INTO Departments(Id, Name, Building) VALUES(201, 'math', 58)
INSERT INTO Departments(Id, Name, Building) VALUES(202, 'cs', 37)
INSERT INTO Students(Id, Name, Login, DeptId) VALUES(17, 'Dina', 'din', 201)
INSERT INTO Students(Id, Name, Login, DeptId) VALUES(89, 'Danny', 'dan', 202)
INSERT INTO Students(Id, DeptId) VALUES(5, 202)

```

The last operation fails, because the field `Name` in the `Students` table was defined as `NOT NULL`.

```sql
INSERT INTO Students(Id, Name, DeptId) VALUES(5, 'Ringo', 202)

```

This one succeeds. The field `Login` received no value, so it is `NULL`. That is fine, since it was not required to be `NOT NULL`.

```sql
INSERT INTO Courses(Id, Name, NAKAZ) VALUES(7, 'infi', 4)
INSERT INTO Courses(Id, Name, NAKAZ) VALUES(8, 'spl', 4)
INSERT INTO Courses VALUES(9, 'ppl', 4)
INSERT INTO StudentsCourses(StudId, CourseId, Year, Grade) VALUES(17, 7, 18, 70)
INSERT INTO StudentsCourses(StudId, CourseId, Year, Grade) VALUES(17, 8, 19, 90)
INSERT INTO StudentsCourses(StudId, CourseId, Year, Grade) VALUES(89, 7, 18, 80)
INSERT INTO StudentsCourses(StudId, CourseId, Year, Grade) VALUES(89, 8, 19, 85)

```

- **The field names may be left out,** as for `ppl`, when the values come in the order of the table's columns. It is not recommended: a change in the table's structure then breaks the code.

**Updating existing records:**

```sql
UPDATE Students SET Login = 'ring'

```

With no `WHERE`, this changes the `Login` field of **all** the students. Besides not being logical, it also fails, because `Login` was defined as `UNIQUE`. So add a criterion with `WHERE`:

```sql
UPDATE Students SET Login = 'ring' WHERE Name = 'Ringo'

```

- **`UPDATE Students SET Login = NULL`** does succeed on all the rows. `UNIQUE` forbids two equal values, and several missing values do not count as equal.

**Deleting records:** one record, records by a criterion, or all the records of a table.

```sql
DELETE FROM Students WHERE Id = 5
DELETE FROM StudentsCourses WHERE Year < 1900
DELETE FROM StudentsCourses

```

### Retrieving data with a query (the important topic)

The general structure is `SELECT` (which fields), `FROM` (which tables), `WHERE` (which records).

```sql
SELECT * FROM Students                           -- every record, every field
SELECT Id, Name FROM Students                    -- every record, some of the fields
SELECT * FROM Students WHERE Id = 17             -- one record
SELECT Id, Name FROM Students WHERE Id < 50      -- some records, some fields
SELECT * FROM Students WHERE Name LIKE 'D%'      -- names that start with D
```

Information in the relational model is kept **compactly**: nothing is repeated, except as a "pointer", a foreign key. So retrieving information usually means **joining** records from different tables.

**An example:** retrieve the students' names, the names of their courses, and the grades.

1. Write `SELECT`, and list the fields you want (with their tables).
2. Write `FROM`, and list the tables that appear in the `SELECT` line.

```sql
SELECT Students.Name, Courses.Name, StudentsCourses.Grade
FROM Students, Courses, StudentsCourses

```

This query returns the **Cartesian product**: every student with every course and every grade. That is 3 × 3 × 4 = 36 rows, and most of them are wrong, such as `Ringo ppl 70`. The query needs **a criterion for matching between the tables**. The right criterion is defined by the foreign keys.

3. **Describe the connection between the tables through the foreign keys, with the keyword `JOIN`.** If a table is needed only to connect two others, add it too.

```sql
SELECT Students.Name, Courses.Name, StudentsCourses.Grade
FROM (Students INNER JOIN StudentsCourses ON Students.Id = StudentsCourses.StudId)
     INNER JOIN Courses ON StudentsCourses.CourseId = Courses.Id

```

```text
Dina infi 70
Dina spl 90
Danny infi 80
Danny spl 85

```

- **`ON`** states the connection between the two tables being joined.
- **`INNER`** is the default, so the word may be left out: `JOIN` alone is an inner join.
- **`AS`** gives a table a temporary name for the query: `FROM Students AS S`, and then `S.Name`. The word `AS` itself may be left out. With two names, the same table can even be joined to itself.

4. **To get only some of the records** (selection), add a `WHERE` part. For example, only the students of the mathematics department:

```sql
SELECT Students.Name, Courses.Name, StudentsCourses.Grade
FROM (Students INNER JOIN StudentsCourses ON Students.Id = StudentsCourses.StudId)
     INNER JOIN Courses ON StudentsCourses.CourseId = Courses.Id
WHERE Students.DeptId = 201

```

```text
Dina infi 70
Dina spl 90

```

To show the department's name as well, join one more table: add `INNER JOIN Departments ON Students.DeptId = Departments.Id`, and `Departments.Name` to the `SELECT` line.

5. **To sort the results,** add an `ORDER BY` part (the default order is by the primary key). For example, ascending by the students' names, and descending by their grades:

```sql
SELECT Students.Name, Courses.Name, StudentsCourses.Grade
FROM (Students INNER JOIN StudentsCourses ON Students.Id = StudentsCourses.StudId)
     INNER JOIN Courses ON StudentsCourses.CourseId = Courses.Id
WHERE Courses.NAKAZ = 4
ORDER BY Students.Name ASC, StudentsCourses.Grade DESC

```

```text
Danny spl 85
Danny infi 80
Dina spl 90
Dina infi 70

```

![INNER JOIN of Alice to prog. Bob and systems are marked because they have no junction row, so they are absent from the result](../../web/public/figures/sql-join.svg)

:::problem id=worked-inner-join title="What an inner join returns" source="materials/lectures/Chapter 13 - Persistance.pptx" kind=worked solution_origin=source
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

### OUTER JOIN

An `INNER JOIN` requires a **two-sided** match. So the query above shows neither the course `ppl`, which no student takes, nor the student Ringo, who takes no course.

An outer join requires only a **one-sided** match: **all the rows of one table** appear. Where a row has no match in the other table, `NULL` fills the other table's fields.

- **`LEFT JOIN`** keeps every row of the table on the left of the word `JOIN`.
- **`RIGHT JOIN`** keeps every row of the table on the right.
- **`FULL JOIN`** keeps every row of both.
- **The word `OUTER`** may be written or left out: `LEFT OUTER JOIN` is the same as `LEFT JOIN`.

**All the courses, plus the students who take them:**

```sql
SELECT Students.Name, Courses.Name, StudentsCourses.Grade
FROM (Students INNER JOIN StudentsCourses ON Students.Id = StudentsCourses.StudId)
     RIGHT OUTER JOIN Courses ON StudentsCourses.CourseId = Courses.Id

```

```text
Dina infi 70
Dina spl 90
Danny infi 80
Danny spl 85
NULL ppl NULL

```

**All the students, plus the courses they take:**

```sql
SELECT Students.Name, Courses.Name, StudentsCourses.Grade
FROM (Students LEFT OUTER JOIN StudentsCourses ON Students.Id = StudentsCourses.StudId)
     LEFT OUTER JOIN Courses ON StudentsCourses.CourseId = Courses.Id

```

```text
Dina infi 70
Dina spl 90
Danny infi 80
Danny spl 85
Ringo NULL NULL

```

- **Both joins are left joins here.** An inner join to `Courses` in the second step would drop Ringo again, because his null `CourseId` matches no course.

**All the students, plus all the courses:** use `FULL JOIN` in both places. The result is the four matched rows, plus `NULL ppl NULL` and `Ringo NULL NULL`.

- **The same result with `UNION`:** a `UNION` puts the rows of two queries together. Write the right-join query, then `UNION`, then the left-join query restricted to its additions with `WHERE Courses.Name IS NULL`.
- **`IS NULL` and `IS NOT NULL`** are the tests for a missing value in a `WHERE` part.

### GROUP BY

`GROUP BY` unites the records that share the value of a field, to compute something over another field of each group: a count, a sum, an average. Take the original join query:

```text
Danny spl 85
Danny infi 80
Dina spl 90
Dina infi 70

```

| Query | Aggregate | Result |
| --- | --- | --- |
| The average grade of each student | `AVG(StudentsCourses.Grade)` | Danny 82.5, Dina 80 |
| The lowest grade of each student | `MIN(StudentsCourses.Grade)` | Danny 80, Dina 70 |
| The highest grade of each student | `MAX(StudentsCourses.Grade)` | Danny 85, Dina 90 |
| The number of courses each student took | `COUNT(StudentsCourses.Grade)` | Danny 2, Dina 2 |
| The total credit points each student earned in courses | `SUM(Courses.NAKAZ)` | Danny 8, Dina 8 |

For example, the average:

```sql
SELECT Students.Name, AVG(StudentsCourses.Grade)
FROM (Students INNER JOIN StudentsCourses ON Students.Id = StudentsCourses.StudId)
     INNER JOIN Courses ON StudentsCourses.CourseId = Courses.Id
GROUP BY Students.Id

```

and the credit points, counting only passed courses:

```sql
SELECT Students.Name, SUM(Courses.NAKAZ)
FROM (Students INNER JOIN StudentsCourses ON Students.Id = StudentsCourses.StudId)
     INNER JOIN Courses ON StudentsCourses.CourseId = Courses.Id
WHERE StudentsCourses.Grade > 55
GROUP BY Students.Id

```

- **The order of the parts:** `WHERE` filters the rows before they are grouped, so it comes before `GROUP BY`.
- **With no `GROUP BY`,** an aggregate runs over all the rows together and gives one row: `SELECT COUNT(*), AVG(Grade) FROM StudentsCourses` gives 4 and 81.25. `COUNT(*)` counts records.

### DISTINCT

`DISTINCT` keeps only one appearance of identical records in the query's result (whole records, not specific fields as in `GROUP BY`).

```sql
SELECT Students.Id, Students.Name
FROM Students INNER JOIN StudentsCourses ON Students.Id = StudentsCourses.StudId

```

```text
17 Dina
17 Dina
89 Danny
89 Danny

```

With `SELECT DISTINCT Students.Id, Students.Name`, the same query returns two rows: `17 Dina` and `89 Danny`.

## An application that manages data in a database

This section designs a general pattern for managing data in a database, and an application that uses it. The application is written in Python, and reaches the database in SQL, through Python's `sqlite3` library.

### A short introduction to Python

- **An interpreted (script) language:** an interpreter reads and runs the code line by line. No compiled file is run, so it is less efficient, and errors show up only at run time.
- **Dynamic:** you do not declare types. A variable has the type of the value it holds now: `x = 3`, then `x = 'abc'`.
- **Strongly typed:** as in Java, you can only run operations that the value's type supports. A type error is found at run time.
- **Object-oriented:** classes, objects on the heap, `self`, a constructor named `__init__`, fields, methods, inheritance, and automatic cleanup.
- **Modules:** a source file ends in `.py` and is called a module. `import` loads one. The system variable `__name__` lets a module avoid running its `main` function when it is only imported.
- **Many libraries,** including `sqlite3` for databases.

### The application: an auto-grader

The application grades programming assignments automatically.

- **The database** holds the students, the assignments (with each one's expected output), and the grades.
- **A folder** holds the submitted files. Each file is named after the student's id, and defines a function `run_assignment()`.
- **The program** runs each submission, compares its result with the expected output, gives 100 or 0, and stores the grade.

The database has three tables:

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

The program is developed in four versions. Each one fixes the previous one's main weakness.

### Version 1: everything in one place

A connection runs SQL, with `?` placeholders for the values. The values are passed separately, in a list.

```python
import sqlite3
_conn = sqlite3.connect('grades.db')

def insert_grade(student_id, assignment_num, grade):
    _conn.execute("INSERT INTO grades (student_id, assignment_num, grade) VALUES (?, ?, ?)",
                  [student_id, assignment_num, grade])
```

The grading function reads the expected output, then runs every submission.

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

- **A cursor** runs a query and holds its result. `fetchone()` returns the next row as a tuple, and `fetchall()` returns all the rows as a list of tuples.
- **`imp.load_source`** loads a Python file as a module, so its `run_assignment` can be called.
- **The comparison is exact.** If the expected output is `'Main'` and the submissions return `'Main'`, `'main'`, and `'Main'`, the grades are 100, 0, and 100.

**The weakness:** the SQL and the grading logic are mixed together. Changing one means editing code that also holds the other, and neither can be reused alone.

### Version 2: a separate persistence layer

Move every SQL statement into one class in its own file, `persistence.py`. The grading file only calls its methods.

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

- **The logic** now calls `psl.get_assignment_expected_output(assignment_num)` and `psl.insert_grade(...)`, and holds no SQL.
- **The leading underscore** in `_PersistenceLayer` marks the class as private by convention. Everyone uses the one object `psl`, which makes it a **singleton**.

**The weakness:** the layer offers exactly what the grading code needs today, and nothing more. If the logic later needs another field of an assignment, the layer must change again.

### Version 3: DTOs, DAOs, and a repository

Make the layer general: let it move **whole records** between the database and the program. The persistence layer is a design pattern with three kinds of objects.

- **A DTO (Data Transfer Object)** is a plain object that represents one record of a table. It is the agreed data structure between the database and the application.
- **A DAO (Data Access Object)** holds the methods that store and retrieve the DTOs of **one table**.
- **A repository** holds the connection, one DAO per table, and the methods that are not about a single table.

**The DTOs.** By convention, a DTO named `Abc` represents the table `abcs`, and its fields have the names of the table's columns. A DTO holds **all** the columns of its table.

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

**A DAO** turns a DTO into an `INSERT`, and a `SELECT` result back into DTOs. By convention, the DAO of the table `abcs` is named `_Abcs`.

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

`_Assignments` and `_Grades` look the same, with their own tables and fields. A DAO gets only the operations the application needs. `_Grades` also returns all the grades, and updates one after an appeal:

```python
    def find_all(self):
        c = self._conn.cursor()
        all = c.execute("SELECT student_id, assignment_num, grade FROM grades").fetchall()
        return [Grade(*row) for row in all]

    def update(self, grade):
        self._conn.execute("UPDATE grades SET grade = (?) WHERE student_id = (?) AND assignment_num = (?)",
                           [grade.grade, grade.student_id, grade.assignment_num])
```

**The repository** ties the DAOs together, and creates the tables.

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

- **`executescript`** runs several SQL statements written in one string.
- **`atexit.register`** registers a function to run when the program ends.

Now the grading logic reads like plain object code:

```python
expected = repo.assignments.find(assignment_num).expected_output
...
repo.grades.insert(Grade(student_id, assignment_num, grade))
```

**A query that spans tables belongs on the repository.** Printing each grade with the student's name could call `repo.students.find` once for every grade, but one join is more efficient. The join's rows fit no DTO, so define a class that matches the returned columns.

```python
class StudentGrade:                # one row of the join's result
    def __init__(self, name, assignment_num, grade):
        self.name = name
        self.assignment_num = assignment_num
        self.grade = grade
```

```python
    # a method of _Repository
    def get_grades_with_names(self):
        all = self._conn.cursor().execute("""
            SELECT s.name, g.assignment_num, g.grade
            FROM grades g JOIN students s ON g.student_id = s.id""").fetchall()
        return [StudentGrade(*row) for row in all]
```

**Where does a piece of code go?**

- **You see an SQL command:** it is not part of the program's logic. It belongs in the persistence layer.
- **It involves only one table** (an `UPDATE` of grades): most likely in the DAO of that table.
- **It has a `JOIN`, or creates the tables:** most likely in the repository.

**The weakness:** the three DAO classes are almost identical. Only the table and field names differ.

### Version 4: one generic DAO

Write the DAO once, for any DTO class, by following three naming rules:

- **the table's name** is the DTO class's name in lower case plus `s` (`Student` → `students`),
- **the table's columns** have the same names as the DTO's fields,
- **the DTO's constructor** takes all the fields as arguments.

With those rules, the DAO can build its SQL from the DTO itself.

```python
class Dao:
    def __init__(self, dto_type, conn):
        self._conn = conn
        self._dto_type = dto_type
        self._table_name = dto_type.__name__.lower() + 's'
```

**`insert`** reads the DTO's fields with `vars()`:

```python
    def insert(self, dto):
        fields = vars(dto)                         # {'id': 3, 'name': 'danny'}
        columns = ','.join(fields.keys())          # 'id,name'
        qmarks = ','.join(['?'] * len(fields))     # '?,?'
        self._conn.execute('INSERT INTO {} ({}) VALUES ({})'
                           .format(self._table_name, columns, qmarks),
                           list(fields.values()))
```

**`find`** builds a `WHERE` from keyword arguments. The `**` operator collects them into a dictionary of column and value.

```python
    def find(self, **keyvals):                     # find(id=17)
        where = ' AND '.join([col + '=?' for col in keyvals.keys()])
        c = self._conn.cursor()
        c.execute('SELECT * FROM {} WHERE {}'.format(self._table_name, where),
                  list(keyvals.values()))
        return orm(c, self._dto_type)
```

`find_all`, `update`, and `delete` are built in the same way. `find` now returns a **list** of DTOs, so the logic writes `repo.assignments.find(num=1)[0]`.

**`orm`** (object-relational mapping) turns the rows of the last query into DTOs. With `SELECT *`, the row's columns may come in a different order from the constructor's arguments, so it matches them by name.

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

- **`col_mapping`** has one entry for each constructor argument, in the constructor's order: the index of that argument's column in the row.
- **An example:** for `Assignment(num, expected_output)` and a row whose columns are `expected_output, num`, the mapping is `[1, 0]`.

The repository now needs only one line per table:

```python
self.students = Dao(Student, self._conn)
self.assignments = Dao(Assignment, self._conn)
self.grades = Dao(Grade, self._conn)
```

**The remaining weakness:** every table still needs a DTO class written by hand. The classes could be generated from the database itself, which describes its own tables and columns (`SELECT TABLE_NAME, COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS`). The notes leave that as an exercise.

To sum up the roles:

- **DTO (data transfer object):** a simple object that represents one row of a table.
- **DAO (data access object):** a class that performs CRUD operations (`Create`, `Read`, `Update`, `Delete`) on a single table.
- **Repository:** a higher layer that holds the connection and the DAOs, creates the tables, and runs the queries that span several tables.

## Practice

:::problem id=ps12-foreign-key title="A teaching assistant's foreign key" source="materials/sessions/SPL_PS12.pptx" kind=exercise solution_origin=derived
A course stores its teaching assistants and its practical sessions in two tables.

- **A teaching assistant** has an id number that identifies them, a name that must always be filled in, and office hours that may be missing.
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
`TA_ID` is declared `INTEGER` {{=REFERENCES TEACHING_ASSISTANTS(ID)|PRIMARY KEY|REFERENCES PRACTICAL_SESSIONS(GroupNum)}}. That makes it a {{=foreign key|primary key|unique column}}.

- **`TA_ID` is a foreign key:** its value must be the `ID` of an existing teaching assistant, so it is declared `REFERENCES TEACHING_ASSISTANTS(ID)`.
- **It is not a primary key:** groups 11 and 12 both have `TA_ID` 1, and a primary key never repeats.
:::

:::check id=ps12-foreign-key-q2
Which declarations fit the description of the two tables?

- [x] `GroupNum INTEGER PRIMARY KEY`
- [ ] `TA_ID INTEGER PRIMARY KEY`
- [x] `ID INTEGER PRIMARY KEY`
- [ ] `OfficeHours TEXT NOT NULL`
- [x] `Name TEXT NOT NULL`

- **The primary keys** are the columns that identify a row: `GroupNum` for a session, and `ID` for a teaching assistant.
- **`TA_ID` cannot be a primary key,** because one teaching assistant may run several sessions, so the value repeats.
- **`Name`** must always be filled in, so it is `NOT NULL`.
- **`OfficeHours`** may be missing, so it must not be `NOT NULL`.
:::

:::check id=ps12-foreign-key-q3
Each statement is tried on its own, on the data shown. Which one does the **foreign key** reject?

- [ ] `INSERT INTO PRACTICAL_SESSIONS VALUES (13, 3, NULL, NULL)`
- [ ] `INSERT INTO PRACTICAL_SESSIONS VALUES (11, 2, 'Room 90', 'Sun 12-14')`
- [x] `INSERT INTO PRACTICAL_SESSIONS VALUES (14, 8, 'Room 90', 'Sun 12-14')`
- [ ] `INSERT INTO PRACTICAL_SESSIONS VALUES (15, 1, 'Room 34', 'Tue 10-12')`

- **Group 14 with `TA_ID` 8:** no teaching assistant has `ID` 8, so the foreign key rejects the row.
- **Group 11 with `TA_ID` 2** is also rejected, but by the primary key: group 11 already exists.
- **Group 13 with `TA_ID` 3** is fine. Yair exists, and a null location and time are allowed.
- **Group 15 with `TA_ID` 1** is fine. Shaked simply runs a third session.
:::

:::

:::problem id=ps12-join title="Joining a session and a teaching assistant" source="materials/sessions/SPL_PS12.pptx" kind=exercise solution_origin=derived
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
Which query returns `Time`, `Location`, `GroupNum`, and the teaching assistant's `Name` for every practical session that has a teaching assistant, and for no other session?

```sql
-- Query A
SELECT ps.Time, ps.Location, ps.GroupNum, ta.Name
FROM PRACTICAL_SESSIONS ps LEFT JOIN TEACHING_ASSISTANTS ta ON ps.TA_ID = ta.ID

-- Query B
SELECT ps.Time, ps.Location, ps.GroupNum, ta.Name
FROM PRACTICAL_SESSIONS ps, TEACHING_ASSISTANTS ta

-- Query C
SELECT ps.Time, ps.Location, ps.GroupNum, ta.Name
FROM PRACTICAL_SESSIONS ps INNER JOIN TEACHING_ASSISTANTS ta ON ps.TA_ID = ta.ID
```

- [ ] Query A
- [ ] Query B
- [x] Query C

- **Query C** keeps only the pairs where `ps.TA_ID` equals `ta.ID`. That is groups 11 and 12, each with Shaked.
- **Query A** keeps every session, so it also returns group 13, with a null `Name`.
- **Query B** has no matching condition, so it is the Cartesian product. It pairs every session with every assistant: 3 times 3 is 9 rows.
:::

:::check id=ps12-join-q2
`TEACHING_ASSISTANTS ta LEFT JOIN PRACTICAL_SESSIONS ps ON ps.TA_ID = ta.ID` returns {{=4|3|2}} rows.

In Matan's row, `GroupNum`, `Location`, and `Time` are {{=all null|copied from group 13|copied from group 11}}.

To get only the matched pairs, with no nulls anywhere, change `LEFT JOIN` to {{=INNER JOIN|RIGHT JOIN|FULL JOIN}}.

- **A left join keeps every row of the left table.** Shaked matches two sessions, so he gives two rows. Matan and Yair match nothing, so each gives one row, with nulls on the session side.
- **Group 13 does not appear.** Its `TA_ID` is null, and null matches no `ID`.
- **An inner join** keeps only matched pairs, so the assistants with no session disappear. A right join or a full join would bring in group 13, with a null `Name`.
:::

:::check id=ps12-join-q3
Which of these are true about the rows that `PRACTICAL_SESSIONS ps INNER JOIN TEACHING_ASSISTANTS ta ON ps.TA_ID = ta.ID` returns?

- [ ] Matan appears once, with null session columns
- [x] Shaked appears twice, once for each group
- [x] Yair does not appear
- [x] Group 13 does not appear

- **Shaked appears twice,** because the inner join produces one row for each matching session, and Shaked runs two groups.
- **Matan and Yair do not appear,** because they run no group, and an inner join drops rows with no match.
- **Group 13 does not appear** for the same reason from the other side: no assistant matches its null `TA_ID`.
:::

:::

:::problem id=ps13-dto-dao title="A vet clinic's DTOs and DAOs" source="materials/sessions/SPL_PS13_PRES.pptx" kind=exercise solution_origin=derived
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

    def insert(self, pet):
        self._conn.execute("INSERT INTO pets (id, name, owner_id) VALUES (?, ?, ?)",
                           [pet.id, pet.name, pet.owner_id])

    def find(self, pet_id):
        c = self._conn.cursor()
        c.execute("SELECT id, name, owner_id FROM pets WHERE id = ?", [pet_id])
        return Pet(*c.fetchone())

    def find_all(self):
        c = self._conn.cursor()
        all = c.execute("SELECT id, name, owner_id FROM pets").fetchall()
        return [Pet(*row) for row in all]

class _Owners:      # insert and find, written the same way for the owners table
    ...

class _Visits:      # insert and find, written the same way for the visits table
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

The `pets` table holds two rows: `(7, 'Loki', 2)` and `(8, 'Mitzi', 2)`.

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

:::check id=ps13-dto-dao-q3
In `repo.pets.find(7)`, the call `c.fetchone()` returns {{=(7, 'Loki', 2)|[(7, 'Loki', 2)]|a Pet object}}.

`Pet(*row)` with that row is the same call as {{=Pet(7, 'Loki', 2)|Pet((7, 'Loki', 2))|Pet(7)}}.

`repo.pets.find_all()` returns {{=a list of two Pet objects|a list of two tuples|one Pet object}}.

- **`fetchone()`** returns one row as a tuple, not a list of rows.
- **The star** spreads the tuple into separate arguments, one for each constructor parameter.
- **`fetchall()`** returns all the rows as a list of tuples, and `find_all` turns each tuple into a `Pet`.
:::

:::check id=ps13-dto-dao-q4
Which of these are true about this persistence layer?

- [x] The logic can add a pet with `repo.pets.insert(Pet(9, 'Rexi', 2))`, without writing any SQL
- [ ] Each of the three DAOs opens its own connection to `clinic.db`
- [x] `create_tables` is on the repository because it concerns all three tables
- [ ] Renaming the column `fee` of `visits` forces a change in `_Pets`

- **The logic talks in objects.** It builds a `Pet` and hands it to the DAO, and only the DAO writes SQL.
- **One connection:** the repository opens it once and passes the same `conn` to every DAO.
- **`create_tables`** is not about one table, so no single DAO owns it.
- **A change in `visits`** touches only `Visit` and `_Visits`. `_Pets` knows only the `pets` table.
:::

:::

:::problem id=ps13-orm-find title="Mapping an album row onto a DTO" source="materials/sessions/SPL_PS13_PRES.pptx" kind=exercise solution_origin=derived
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

# written by hand, inside the DAO of albums
def find(self, title):
    c = self._conn.cursor()
    c.execute("SELECT title, artist, year FROM albums WHERE title = ?", [title])
    return Album(*c.fetchone())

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

:::check id=ps13-orm-find-q3
Which of these are true about `row_map`, `col_mapping`, and the hand-written `find`?

- [x] `row_map((1959, 'Kind of Blue', 'Miles Davis'), [0, 1, 2], Album)` raises no error, and returns an album whose `title` is 1959
- [ ] `row_map` has to be written again for every new DTO class
- [x] The hand-written `find` returns a wrong `Album`, with no error, if its query is changed to `SELECT *`
- [x] The same `row_map` builds another DTO when it gets that class as `dto_type`, with a mapping that fits it

- **Python does not check types here,** so a wrong mapping gives a wrong object silently. That is why the mapping must be built with care.
- **`row_map` is generic:** the class and the mapping are parameters, so one function serves every DTO.
- **The hand-written `find`** works only while its `SELECT` lists the columns in constructor order. `SELECT *` returns the table's order, with `year` first.
:::
:::

:::problem id=prac-sql-constraints title="Which gym statement fails?" source="materials/lectures/Chapter 13 - Persistance.pptx" kind=exercise solution_origin=derived
A gym keeps its membership plans, its members, and their check-ins. The database enforces foreign keys.

```sql
CREATE TABLE plans (id INTEGER PRIMARY KEY,
                    name TEXT UNIQUE NOT NULL,
                    monthly_fee INTEGER);

CREATE TABLE members (id INTEGER PRIMARY KEY,
                      name TEXT NOT NULL,
                      email TEXT UNIQUE,
                      plan_id INTEGER,
                      FOREIGN KEY (plan_id) REFERENCES plans(id));

CREATE TABLE checkins (member_id INTEGER,
                       day TEXT,
                       branch TEXT,
                       minutes INTEGER,
                       PRIMARY KEY (member_id, day, branch),
                       FOREIGN KEY (member_id) REFERENCES members(id));
```

```text
plans                      members
id  name   monthly_fee     id  name  email          plan_id
1   basic  120             10  Noa   noa@mail.com   1
2   gold   200             11  Omer  omer@mail.com  2
                           12  Tal   NULL           2

checkins
member_id  day         branch  minutes
10         2024-03-01  north   45
```

:::check id=prac-sql-constraints-q1
Each insert is tried on its own, on the data shown. Which of them fail?

- [x] `INSERT INTO members(id, name, plan_id) VALUES (13, 'Adi', 3)`
- [ ] `INSERT INTO members(id, name, plan_id) VALUES (14, 'Lior', 1)`
- [x] `INSERT INTO members(id, email, plan_id) VALUES (15, 'gal@mail.com', 1)`
- [ ] `INSERT INTO members(id, name, email, plan_id) VALUES (16, 'Noa', 'noa2@mail.com', 2)`
- [x] `INSERT INTO members(id, name, email, plan_id) VALUES (17, 'Ziv', 'omer@mail.com', 1)`

- **Adi:** plan 3 does not exist, so the foreign key on `plan_id` rejects the row.
- **Lior** is fine. His `email` is null, which is allowed, because `email` is not `NOT NULL`. Two missing values do not count as equal, so Tal's null is no clash with `UNIQUE`.
- **Member 15 has no name,** and `name` is `NOT NULL`.
- **A second Noa** is fine. `name` is not `UNIQUE`, and her id and email are new.
- **Ziv** reuses Omer's email, and `email` is `UNIQUE`.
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

:::check id=prac-sql-constraints-q3
Noa (member 10) already has one check-in: `2024-03-01`, branch `north`.

A new row for Noa on `2024-03-02` at `north` is {{=allowed|rejected}}.

A new row for Noa on `2024-03-01` at `south` is {{=allowed|rejected}}.

A new row for Noa on `2024-03-01` at `north`, with 60 minutes, is {{=rejected|allowed}}.

- **The primary key of `checkins`** is member, day, and branch together. Only the full combination must be unique.
- **Another day, or another branch,** gives a new combination, so the row is allowed.
- **The same member, day, and branch** is a duplicate key. The different `minutes` does not help, because `minutes` is not part of the key.
:::
:::

:::problem id=prac-sql-join-steps title="Joining passengers, bookings, and flights" source="materials/lectures/Chapter 13 - Persistance.pptx" kind=exercise solution_origin=derived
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
Which query returns exactly the right rows?

- [ ] Query A
- [ ] Query B
- [x] Query C

- **Query C** follows the two foreign keys: each booking is matched to its passenger through `passenger_id`, and to its flight through `flight_id`.
- **Query B** has no join condition, so it is the Cartesian product: every passenger with every flight and every booking.
- **Query A** compares a passenger's id with a flight's id. Those two numbers mean different things, so the match is meaningless.
:::

:::check id=prac-sql-join-steps-q2
Query B returns {{=60|5|12}} rows. Query C returns {{=5|60|4}} rows. Query A returns {{=0|5|60}} rows.

In the result of Query C, Ziv {{=does not appear|appears once, with nulls|appears in every row}}, and Tokyo {{=does not appear|appears once, with nulls|appears in every row}}.

- **Query B:** 4 passengers, times 3 flights, times 5 bookings, is 60.
- **Query C:** one row for each booking, so 5.
- **Query A:** the passenger ids are 1 to 4 and the flight ids are 10 to 12, so no pair is equal, and nothing is returned.
- **Ziv and Tokyo** match no booking, and an inner join keeps only matched rows. A `LEFT JOIN` from `passengers` would keep Ziv, with nulls.
:::

:::check id=prac-sql-join-steps-q3
Query C with `WHERE passengers.country = 'IL'` added returns {{=3|5|2}} rows.

Now also add `ORDER BY passengers.name ASC, bookings.price DESC`. The first row is {{=Maya, Paris, 300|Maya, Rome, 220|Sara, Paris, 280}}, and the last row is {{=Sara, Paris, 280|Maya, Rome, 220|Liam, Paris, 310}}.

- **`WHERE`** keeps only the bookings of passengers from `IL`: two of Maya and one of Sara. Ziv is from `IL` too, but he has no booking to keep.
- **`ORDER BY`** sorts by name first, so Maya's rows come before Sara's.
- **Within the same name,** the price goes down, so Maya's 300 comes before her 220.
:::
:::

:::problem id=prac-sql-group title="Counting deliveries with GROUP BY" source="materials/lectures/Chapter 13 - Persistance.pptx" kind=exercise solution_origin=derived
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
Which query returns the average tip of each zone?

```sql
-- Query A
SELECT zone, AVG(tip)
FROM deliveries
GROUP BY courier_id

-- Query B
SELECT zone, AVG(tip)
FROM deliveries

-- Query C
SELECT zone, AVG(tip)
FROM deliveries
GROUP BY zone
```

- [ ] Query A
- [ ] Query B
- [x] Query C, which gives `north` 20 and `south` 35

- **Group by what you want one row for.** One row for each zone means `GROUP BY zone`. The three `north` tips, 10, 30, and 20, average to 20. The two `south` tips, 20 and 50, average to 35.
- **Query A** groups by courier, so each average mixes both zones.
- **Query B** has no `GROUP BY`, so `AVG` runs over all five tips together and gives one row, 26.
:::

:::check id=prac-sql-group-q3
To count only the deliveries in the north, `WHERE deliveries.zone = 'north'` goes {{=before GROUP BY|after GROUP BY}}. Then Gil gets {{=2|3|1}} and Rona gets {{=1|2|0}}.

Back to the original query, with `SUM(deliveries.tip)` in place of the `COUNT`: Gil gets {{=60|3|30}} and Rona gets {{=70|2|50}}.

`SELECT DISTINCT couriers.name` over the same join returns {{=2|5|3}} rows.

- **`WHERE` filters rows before they are grouped.** Gil keeps deliveries 1 and 3, and Rona keeps delivery 4.
- **`SUM`** adds the tips of each group: 10 + 20 + 30 for Gil, and 20 + 50 for Rona.
- **Without `DISTINCT`,** the join gives one row for each delivery, so the names fill five rows. `DISTINCT` keeps one copy of each identical row: Gil and Rona.
:::
:::

:::examnote
- **What the question looks like:** it describes a small business in a few sentences. Older exams ask you to design the tables and keys and write one `SELECT`. Newer ones ask for a persistence layer in Python: the `CREATE TABLE` commands, the DTO classes, a DAO with `insert` or `update`, and one query.
- **What loses points in the design:** a list squeezed into one field, the same data stored twice, missing primary or foreign keys, and a primary key with more fields than it needs.
- **What loses points in the query:** reading several tables with no `JOIN`, a join on the wrong fields, and a missing `WHERE` condition.
- **DAO or repository:** a query over one table belongs in that table's DAO. A query that reads more than one table belongs in the repository.
- **Unusual syntax is given.** When a question needs something like `LIMIT` or `YEAR(date)`, the exam shows it.
:::

:::problem id=exam-15a-q4 title="The BigApple schema" source="materials/exams/15-a.pdf" kind=exam solution_origin=source
The phone company BigApple stores data about its customers and the actions they perform on their phones.

- **Each customer:** a name, a phone number, a joining date, and links to family members, who are also BigApple customers.
- **Each action** of a customer is stored with its date. The kinds of action are: sending a message to a number, receiving a message from a number, calling a number, and a missed call from a number.
- **Part A:** define a data model for this information.
- **Part B:** write an SQL query that returns the messages received by the family members of Ringo Starr.

The exam's solution uses this simple model. A row of `Relatives` says that the customer `FamilyMember` is a relative of the customer `Subscriber`.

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
Which of these are true about the design? The graders' notes took points off for the wrong ones.

- [x] The family links get their own table, `Relatives`, because one customer may have many relatives
- [ ] One field on `Subscribers` that holds the list of all the relatives' numbers would be an equally good design
- [x] A row of `Relatives` holds only the two phone numbers, not a second copy of the relative's name and date
- [ ] The family members of a customer can be found without `Relatives`, as the customers with the same family name
- [x] Each action points at its customer with the field `Subscriber`. The customer's row does not point at the actions

- **A list is one more table.** A list of relatives squeezed into one field cannot be joined, and it lost 3 points.
- **No repeated data.** Copying the relative's details into `Relatives`, or the customer's details into every action, stores the same data twice.
- **A shared family name** does not identify relatives. That assumption lost up to 3 points.
:::

:::check id=exam-15a-q4-q2
In the query of Part B, the row of Ringo Starr is found with `Subscribers.Name = 'Ringo Starr'`.

The received messages are the activities with `Activities.Type =` {{='Message Received'|'Ringo Starr'|'Relatives'}}.

The activities that are wanted are those whose `Activities.Subscriber` equals {{=Relatives.FamilyMember|Relatives.Subscriber|Subscribers.PhoneNumber}}.

- **`Activities.Subscriber`** is the customer the action belongs to. The query wants the actions of the relatives.
- **In the rows of `Relatives` that start from Ringo,** `Relatives.Subscriber` is Ringo's own number, and `Relatives.FamilyMember` is the relative's number.
:::

:::check id=exam-15a-q4-q3
Which query returns the messages received by the family members of Ringo Starr?

```sql
-- Query A
SELECT Activities.Content
FROM (Subscribers JOIN Relatives
        ON Subscribers.PhoneNumber = Relatives.Subscriber)
     JOIN Activities
        ON Relatives.Subscriber = Activities.Subscriber
WHERE Subscribers.Name = 'Ringo Starr' AND
      Activities.Type = 'Message Received'

-- Query B
SELECT Activities.Content
FROM Subscribers JOIN Activities
        ON Subscribers.PhoneNumber = Activities.Subscriber
WHERE Subscribers.Name = 'Ringo Starr' AND
      Activities.Type = 'Message Received'

-- Query C
SELECT Activities.Content
FROM (Subscribers JOIN Relatives
        ON Subscribers.PhoneNumber = Relatives.Subscriber)
     JOIN Activities
        ON Relatives.FamilyMember = Activities.Subscriber
WHERE Subscribers.Name = 'Ringo Starr' AND
      Activities.Type = 'Message Received'
```

- [ ] Query A
- [ ] Query B
- [x] Query C

- **The path of Query C:** from Ringo's row in `Subscribers`, through `Relatives` to each relative's number, and then to that relative's activities.
- **Query B** skips `Relatives`, so it returns Ringo's own messages. That mistake lost 2 points.
- **Query A** goes through `Relatives`, but then matches `Relatives.Subscriber`, which is Ringo's number again. It returns Ringo's own messages, once for each relative.
:::

:::check id=exam-15a-q4-q4
Moed B of the same year kept this model and asked to add the kind of each family link (siblings, parent and child, and so on). Where does the new field `Relationship` go?

- [ ] On `Subscribers`, because the link belongs to the customer
- [x] On `Relatives`, because the kind belongs to a pair of customers
- [ ] On `Activities`, because that table already has a `Type` field

- **A customer has several relatives,** each with a different kind of link. One field on `Subscribers` could hold only one kind.
- **Each row of `Relatives` is one pair,** so the kind of that pair's link is a field of that row. This is what the solution of moed B does.
:::

:::

:::problem id=exam-16a-q4 title="Abbey Road tapes" source="materials/exams/16-a.pdf" kind=exam solution_origin=source
The Abbey Road studios in London want to organize their archive of recording tapes in a relational database.

- **A tape** has a date, a song, the band's name, a list of the participants in the recording, and a take number. A song is usually recorded many times, each try is a "take", and each tape holds one take.
- **The participants** have different roles: players (one player may play several instruments in the same recording), singers, and recording technicians.
- **Part A:** define a data model for the archive.
- **Part B:** write an SQL query that returns the take numbers and the songs in which Billy Preston took part as a keyboard player, in the Beatles' recordings of January 1969, sorted by date in ascending order.

The exam's solution uses three tables. A row of `Participants` is one person in one role.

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

:::check id=exam-16a-q4-q2
The query of Part B ends like this. Fill in the two blanks.

```sql
WHERE Tapes.Date >= '1969-01-01' AND Tapes.Date {{=<= '1969-01-31'|= '1969-01-31'|>= '1969-12-31'}} AND
      Tapes.Band = 'The Beatles' AND
      Participants.Name = 'Billy Preston' AND
      Participants.Role = 'Keyboards'
ORDER BY Tapes.Date {{=ASC|DESC}}
```

- **January 1969** is every date from the first of the month to the last, so the second condition is "up to January 31".
- **`ASC`** sorts in ascending order, the oldest tape first.
:::

:::check id=exam-16a-q4-q3
The query of Part B starts with `SELECT Tapes.Song, Tapes.Take`. Which `FROM` part is right?

```sql
-- Version A
FROM Tapes INNER JOIN Participants ON Tapes.Band = Participants.Name

-- Version B
FROM Tapes INNER JOIN TapeParticipants ON Tapes.Id = TapeParticipants.TapeId
     INNER JOIN Participants ON Participants.Id = TapeParticipants.ParticipantId

-- Version C
FROM Tapes INNER JOIN TapeParticipants ON Tapes.Id = TapeParticipants.ParticipantId
     INNER JOIN Participants ON Participants.Id = TapeParticipants.TapeId
```

- [ ] Version A
- [x] Version B
- [ ] Version C

- **Version B follows the foreign keys:** a tape to its rows in `TapeParticipants`, and each of those rows to its participant.
- **Version A** matches a band's name to a person's name, and skips the junction table.
- **Version C** crosses the keys: it compares a tape's id with a participant's id. Those are unrelated numbers.
:::

:::

:::problem id=exam-17a-q4 title="A glasses shop" source="materials/exams/17-a.pdf" kind=exam solution_origin=source
Write a persistence layer for an online glasses shop. It must support these needs:

- **Adding glasses to the stock:** each pair of glasses has a model number and a price (a whole number).
- **Registering a new customer:** a name and an id number.
- **A purchase:** the customer gives their id number and the model number. The shop issues a receipt with the purchase details and a unique receipt number, which the shop supplies.
- **A price inquiry:** print the price of a given model.
- **A receipts report:** print all the receipts that were issued.

The exam asks for a function that creates the tables, the DTO classes, and a DAO for each DTO, written by hand (not the generic DAO). A DAO needs only the operations that the shop's needs require. This is the exam's solution, with `...` where the questions ask.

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
What does `find_all` return in place of the `...`?

- [ ] `Receipt(*all)`
- [x] `[Receipt(*r) for r in all]`
- [ ] `Receipt(all[0], all[1], all[2])`

- **`fetchall()`** returns a list of rows, and each row is a tuple of three values.
- **Each row becomes one DTO:** `Receipt(*r)` spreads the row's three values into the constructor, and the list comprehension does it for every row.
- **`Receipt(*all)`** would pass whole rows as the constructor's arguments, one row for each argument.
:::

:::check id=exam-17a-q4-q3
Which of these are true about this solution?

- [x] `Customers` has only `insert`, because the only need that touches customers is registering a new one
- [ ] `Receipt` should also hold the price, so that the report can print it
- [x] No DAO has a `delete` method, because none of the shop's needs deletes data
- [x] `receipts` has two foreign keys, one to the customer and one to the product

- **Only the needed operations:** the exam says not to write operations that the listed needs do not require, such as `delete`.
- **No repeated data:** the price is stored once, in `products`. A receipt points at its product through `product_type`.
- **A receipt links a customer to a product,** so each of the two fields is a foreign key.
:::

:::

:::problem id=exam-17b-q4 title="Garage jobs" source="materials/exams/17-b.pdf" kind=exam solution_origin=derived
Write a persistence layer for a garage. It must support these needs:

- **Adding a new job:** each job has a car number, a description of the fault, and a job number, which the manager supplies.
- **Registering a new worker:** a name and an id number.
- **Assigning a worker to a job:** the manager gives the worker's id number and the job number, and also states that the job is not finished yet.
- **Finishing a job:** when a worker finishes one of the jobs assigned to them, they report the job number, and from that moment the job counts as done.
- **Jobs in progress:** print the numbers of all the jobs that are not finished yet.

The exam asks for the `CREATE TABLE` commands, the DTO classes, and a DAO for each DTO, written by hand, with only the operations that the needs require. One design that fits. In `finished`, 0 means not finished and 1 means finished.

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
`assignments` is an object of the DAO class `Assignments`. The manager assigns worker 7 to job 4 with:

`assignments.insert(Assignment(7, 4,` {{=0|1|None}}`))`

Later, `finish(4)` runs an {{=UPDATE|DELETE|INSERT}} statement.

- **The manager states that the job is not finished yet,** so the new row gets 0 in `finished`. The field is `NOT NULL`, so it cannot be left empty.
- **Finishing a job** changes a field of an existing row. That is an `UPDATE`.
:::

:::check id=exam-17b-q4-q2
Which statement does `find_unfinished` run, to get the numbers of the jobs in progress?

- [ ] `SELECT num FROM jobs WHERE finished = 0`
- [ ] `SELECT job_num FROM assignments WHERE finished = 1`
- [x] `SELECT job_num FROM assignments WHERE finished = 0`

- **The field `finished` is in `assignments`,** not in `jobs`. So the first statement names a field that `jobs` does not have.
- **Only job numbers are asked for,** and `assignments` already has them, so no join is needed.
- **The second statement** returns the finished jobs.
:::

:::check id=exam-17b-q4-q3
Which of these are true about this design?

- [x] `finish` runs `UPDATE assignments SET finished = 1 WHERE job_num = ?`, with `[job_num]` as its values
- [ ] `finish` should delete the row of the assignment
- [x] `Assignments` needs no `delete` method, because none of the garage's needs deletes data
- [x] Assigning a worker to a job whose number is not in `jobs` breaks a foreign key

- **The worker reports only the job number,** so the `WHERE` part uses only `job_num`.
- **Deleting the row** would lose the record that the job was assigned and done. The need is to mark the job as done.
- **Both `worker_id` and `job_num` are foreign keys,** so an assignment can only name a worker and a job that exist.
:::

:::

:::problem id=exam-18a-q4 title="A question bank" source="materials/exams/18-a.pdf" kind=exam solution_origin=source
A yearly course has collected many exam questions, and wants to organize them in a relational database.

- **Each question** has its text.
- **Each year,** a question that is given in moed A has a question that is given in its place in moed B.
- **The rule:** a question may come back in different years, but it is never given twice in the same year.

The exam gives these tables and asks for the two primary keys. A row of `questions2years` says: in `year`, question A was given in moed A and question B took its place in moed B. A row of `grades` holds the average grade of a question in a year.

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
CREATE TABLE grades (
    question_id       INT     NOT NULL,
    grade             INT     NOT NULL,
    year              INT     NOT NULL,
    FOREIGN KEY(question_id) REFERENCES questions(id),
    PRIMARY KEY (______________)
);
```

:::check id=exam-18a-q4-q1
The primary key of `questions2years` is {{=question_id_A, question_id_B, year|question_id_A, question_id_B|no key at all}}.

The primary key of `grades` is {{=question_id, year|question_id, grade|no key at all}}.

- **Every table must have a primary key,** so "no key" is never the answer.
- **`question_id_A, question_id_B`** is not enough: the same pair of questions may come back in another year, and that row would be rejected. The exam's answer adds the year.
- **`question_id, grade`** would let one question have two different grades in the same year. A question is given once in a year, so it has one grade for each year.
:::

:::check id=exam-18a-q4-q2
With the two keys of the exam's answer, the tables hold these rows:

- `questions2years`: `(3, 8, 2018)`
- `grades`: `(3, 50, 2018)`

Questions 3 and 8 exist. Each insert is tried on its own. Which of them are rejected?

- [ ] `INSERT INTO questions2years VALUES (3, 8, 2019)`
- [x] `INSERT INTO questions2years VALUES (3, 8, 2018)`
- [x] `INSERT INTO grades VALUES (3, 70, 2018)`
- [ ] `INSERT INTO grades VALUES (3, 50, 2019)`

- **The same pair of questions in 2019** is a new key, because the year is part of the key. A question may come back in another year.
- **The same pair in 2018 again** is a duplicate key.
- **A second grade for question 3 in 2018** is a duplicate key, even though the grade is different: the grade is not part of the key.
- **A grade for question 3 in 2019** is a new key.
:::

:::check id=exam-18a-q4-q3
Which query returns the texts of the questions that were given in moed B in place of the moed A questions of 2018 whose average grade was below 56?

```sql
-- Query 1
SELECT questions.text
FROM grades JOIN questions ON grades.question_id = questions.id
WHERE grades.year = 2018 AND grades.grade < 56;

-- Query 2
SELECT questions.text
FROM questions2years JOIN questions ON questions2years.question_id_B = questions.id
     JOIN grades ON questions.id = grades.question_id
WHERE questions2years.year = 2018 AND grades.grade < 56;

-- Query 3
SELECT questions.text
FROM questions2years JOIN questions ON questions2years.question_id_B = questions.id
     JOIN grades ON questions2years.question_id_A = grades.question_id
WHERE questions2years.year = 2018 AND grades.grade < 56;
```

- [ ] Query 1
- [ ] Query 2
- [x] Query 3

- **Two different questions are involved.** The grade is checked on the moed A question, and the text is taken from the moed B question.
- **Query 3** joins `questions` through `question_id_B`, for the text, and `grades` through `question_id_A`, for the grade. This is the exam's answer.
- **Query 2** joins `grades` to the moed B question, so it checks the wrong grade.
- **Query 1** never reads `questions2years`, so it returns the texts of the weak questions themselves.
:::

:::

:::problem id=exam-19a-q4 title="An Airbnb persistence layer" source="materials/exams/19-a.pdf" kind=exam solution_origin=source
Airbnb asks for a persistence layer. It must support this information:

- **Users:** some only rent properties, some are hosts, and some are both. Each user has a serial number `id`.
- **Properties:** each property has a serial number `property_id`, a single host, a price per night, and a description. A user may be the host of several properties.
- **Rentals:** a rental has a guest, a property (and so its host), a check-in date, and a check-out date.
- **Recommendations:** at the end of each rental, the host writes a recommendation on the guest, and the guest writes one on the host, about that property.

A graduate of the course wrote the tables but forgot all the keys. Part A asks to complete them, so that the database is defined efficiently.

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

In `Properties`: `FOREIGN KEY(host_id) REFERENCES` {{=Users(id)|Properties(property_id)|Rentals(user_id)}}

In `Rentals`: `FOREIGN KEY(user_id) REFERENCES Users(id)` and `FOREIGN KEY(property_id) REFERENCES` {{=Properties(property_id)|Users(id)|Rentals(property_id)}}

In `Rentals`: `PRIMARY KEY(`{{=property_id, check_in|property_id|user_id, property_id}}`)`

- **A host is a user,** so `host_id` points at `Users`. There is one table of people, because the same user can be a guest and a host.
- **A rental** points at its guest and at its property. The host is known from the property, so `Rentals` has no `host_id`.
- **`property_id, check_in`** identifies a rental: a property has one rental that starts on a given day.
- **`property_id` alone** would let a property be rented only once ever. **`user_id, property_id`** would stop a guest from coming back to the same property.
- **A key should be minimal.** Answers that put both dates in the key lost a point.
:::

:::check id=exam-19a-q4-q2
Part B asks for the DTO and the DAO of the table `Users`. Fill in the blanks.

```python
class User(object):
    def __init__(self, {{=id, name|conn|user_id}}):
        self.id = id
        self.name = name

class _Users:
    def __init__(self, conn):
        self._conn = conn

    def insert(self, user_id, name):
        self._conn.cursor().execute("""
            INSERT INTO Users (id, name) VALUES ({{=?, ?|id, name|user_id, name}})
        """, [{{=user_id, name|self.id, self.name|name}}])
```

- **The DTO** holds all the columns of its table, and `Users` has two: `id` and `name`.
- **The SQL text holds a `?` for each value.** The values themselves are passed separately, in the list.
- **The list** gives the values in the order of the `?` marks: first the id, then the name.
:::

:::check id=exam-19a-q4-q3
Part C: for a given property, return every recommendation that its guests wrote: the guest's name, the check-out date, and the recommendation (`rec_on_host`). Rentals with no recommendation are filtered out. `$property_id` stands for the given property. Which query is right?

```sql
-- Query A
SELECT name, check_out, rec_on_host
FROM Rentals INNER JOIN Users ON user_id = Users.id
WHERE rec_on_host IS NOT NULL AND Rentals.property_id = $property_id

-- Query B
SELECT name, check_out, rec_on_host
FROM Rentals INNER JOIN Properties ON Rentals.property_id = Properties.property_id
     INNER JOIN Users ON Properties.host_id = Users.id
WHERE rec_on_host IS NOT NULL AND Rentals.property_id = $property_id

-- Query C
SELECT name, check_out, rec_on_host
FROM Rentals INNER JOIN Users ON user_id = Users.id
WHERE Rentals.property_id = $property_id
```

- [x] Query A
- [ ] Query B
- [ ] Query C

- **Query A** joins each rental to its guest through `user_id`, and keeps the rentals of the given property that have a recommendation.
- **Query B** joins `Users` through the property's `host_id`, so `name` is the host's name, not the guest's. The solution marks this condition as a significant mistake.
- **Query C** has no `IS NOT NULL` test, so it also returns the rentals whose recommendation is missing.
:::

:::

:::problem id=exam-20a-q4 title="A Netflix persistence layer" source="materials/exams/20-a.pdf" kind=exam solution_origin=source
Netflix asks for a persistence layer that follows its users and the movies they watch.

- **Users** have only an `id` and a `name`.
- **Movies** have an `id`, a `name`, a `description`, and may belong to categories (more than one is possible): Action, Drama, Romance, or kids. A movie also has a rating: an average `score` and the number of users who scored it, `num_scorers`.
- **A movie watch** is defined by the user, the movie, and the date. At the end of a watch, the user may give the movie a score from 1 to 10 and add a free-text `review`.
- **Assume** that a user does not watch the same movie more than once on the same day.

A graduate of the course wrote the tables but forgot all the keys. Part A asks to complete them.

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

The `??` after `id INT`, in `Users` and in `Movies`, is {{=PRIMARY KEY|FOREIGN KEY|NOT NULL}}.

In `Movie_watches`: `FOREIGN KEY(user_id) REFERENCES Users(id)` and `FOREIGN KEY(movie_id) REFERENCES` {{=Movies(id)|Users(id)|Movie_watches(movie_id)}}

In `Movie_watches`: `PRIMARY KEY(`{{=user_id, movie_id, date|user_id, movie_id|movie_id, date}}`)`

- **Each user and each movie** is identified by its `id`.
- **A watch** points at its user and at its movie, so it has two foreign keys.
- **`user_id, movie_id, date`** identifies a watch, because a user does not watch the same movie twice on the same day.
- **`user_id, movie_id`** would stop a user from watching a movie again on another day. **`movie_id, date`** would let only one user watch a movie on a given day.
:::

:::check id=exam-20a-q4-q2
Part B: when a user starts to watch a movie, a row is added to `Movie_watches`. At the end, the user may give a score and a review. The exam asks for the DTO `Movie_watch`, and for the DAO methods `insert(self, user_id, movie_id, date)` and `update(self, user_id, movie_id, date, score, review)`. Which of these are true about the solution?

- [x] The constructor of `Movie_watch` takes all five fields: `user_id`, `movie_id`, `date`, `score`, and `review`
- [ ] The constructor of `Movie_watch` takes only `user_id`, `movie_id`, and `date`, because a new row has only these
- [x] `insert` runs `INSERT INTO Movie_watches (user_id, movie_id, date) VALUES (?,?,?)`
- [x] `update` runs `UPDATE Movie_watches SET score = (?), review = (?) WHERE user_id = (?) AND movie_id = (?) AND date = (?)`
- [ ] `update` needs only `WHERE movie_id = (?)` to find the right row

- **A DTO represents a whole row of its table,** so it holds all five fields. The solution notes that many students wrote only the first three.
- **`insert`** fills the three fields that are known when the watch starts. `score` and `review` may be empty, so they stay null.
- **`update`** must find one row, and a row is identified by its primary key: the user, the movie, and the date. `movie_id` alone would change the watches of every user.
:::

:::check id=exam-20a-q4-q3
Part C: for a user's `id` and a year, return the list of that user's watches in that year: the date, the movie's name, the score, and the review. The exam gives a hint: `YEAR(date)` takes the year out of a date. `$id` and `$year` stand for the given values. Which query is right?

```sql
-- Query A
SELECT date, Movies.name, Movie_watches.score, Movie_watches.review
FROM Movies INNER JOIN Movie_watches ON Movies.id = Movie_watches.user_id
WHERE user_id = $id AND YEAR(date) = $year

-- Query B
SELECT date, Movies.name, Movie_watches.score, Movie_watches.review
FROM Movies INNER JOIN Movie_watches ON Movies.id = Movie_watches.movie_id
WHERE user_id = $id AND YEAR(date) = $year

-- Query C
SELECT date, Movies.name, Movie_watches.score, Movie_watches.review
FROM Movies, Movie_watches
WHERE user_id = $id AND YEAR(date) = $year
```

- [ ] Query A
- [x] Query B
- [ ] Query C

- **Query B** joins each watch to its movie through the foreign key `movie_id`, then keeps the given user's watches of the given year.
- **Query A** compares a movie's id with a user's id. Those are unrelated numbers.
- **Query C** has no join condition, so every watch of the user is paired with every movie.
- **`Movie_watches.score`** is written with its table, because `Movies` has a `score` field too.
:::

:::

To sum up, a database management system is a run-time environment for data that outlives the process. You design its tables from your classes, reach them in SQL, and keep the SQL inside a persistence layer of DTOs, DAOs, and a repository, so the logic never depends on how the data is stored.

- **Next:** [Course review](topic:course-review) goes over the main topics, the design patterns, and the structure of the exam.
