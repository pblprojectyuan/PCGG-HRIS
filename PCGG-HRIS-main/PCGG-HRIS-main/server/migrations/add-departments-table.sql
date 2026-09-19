-- Create departments table
CREATE TABLE IF NOT EXISTS departments (
  id SERIAL PRIMARY KEY,
  code VARCHAR(10) UNIQUE NOT NULL,
  name VARCHAR(100) NOT NULL,
  description TEXT,
  is_active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

-- Insert default departments
INSERT INTO departments (code, name, description) VALUES
  ('EXEC', 'Executive Office', 'Executive leadership and management'),
  ('HR', 'Human Resources', 'Employee management and development'),
  ('FIN', 'Finance', 'Financial management and accounting'),
  ('LEGAL', 'Legal', 'Legal affairs and compliance'),
  ('ADMIN', 'Administration', 'Administrative support and operations'),
  ('IT', 'IT', 'Information technology and systems')
ON CONFLICT (code) DO NOTHING;
