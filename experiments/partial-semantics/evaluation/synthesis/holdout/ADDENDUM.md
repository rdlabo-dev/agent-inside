# Table layout clarification

Before generation or inference, the study owner requested the existing optional layout declaration for list tools. Each published register has one list, an immutable unique row code and one completeness flag. Declare only those names in `layout: { list, id, complete }` on every current and archived list definition. The declaration is constant per tool and contains no query, filter, answer or access decision. Other tools receive no layout. This does not change the plan, cases, allocation, scoring or tool availability.

The ordered-path requirement applies to dependencies. Every linked lookup in this panel consumes the immediately preceding identifier and has an explicit predecessor. For use on independent tasks elsewhere, the scorer allows unrelated reads in either order and permits their execution to overlap. Only the private key contains these dependency indices.
