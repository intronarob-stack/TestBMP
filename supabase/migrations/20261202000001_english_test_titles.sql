-- Switch the interface language to English: test titles shown in the
-- exported xlsx ("Assigned test" column) and used as a fallback label.
update public.tests set title = 'Functional Test' where code = 'functional';
update public.tests set title = 'Technical Test'  where code = 'technical';
update public.tests set title = 'Angular Test'    where code = 'angular';
